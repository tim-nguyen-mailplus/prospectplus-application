import { NextRequest, NextResponse } from 'next/server';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  buildCompletionDocId,
  canUndoInvoicingCompletion,
} from '@/lib/invoicing-completion-utils';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UndoCompletionSchema = z.object({
  franchiseeName: z.string().trim().min(1, 'Franchisee name is required'),
  billingMonth: z.string().regex(/^\d{4}-\d{2}$/, 'Invalid billing month (expected YYYY-MM)'),
  reason: z.string().trim().max(500).optional().nullable(),
});

interface AuthorizedCaller {
  uid: string;
  name: string;
  email: string | null;
}

async function authorizeUndoCaller(req: NextRequest): Promise<AuthorizedCaller | null> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;

  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = decoded.uid;
    if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) return null;

    const db = getFirestore(adminApp);
    const userDoc = await db.collection('users').doc(uid).get();
    const userData = userDoc.exists ? userDoc.data() : undefined;
    const isSuperAdmin = SUPER_ADMIN_UIDS.includes(uid);

    if (!canUndoInvoicingCompletion(userData, isSuperAdmin)) {
      return null;
    }

    const name =
      String(
        userData?.displayName ||
          userData?.name ||
          [userData?.firstName, userData?.lastName].filter(Boolean).join(' ') ||
          decoded.name ||
          decoded.email ||
          uid
      ).trim();

    return {
      uid,
      name,
      email: (userData?.email as string | undefined) || decoded.email || null,
    };
  } catch {
    return null;
  }
}

function extractBillingYearMonthsFromInvoice(inv: Record<string, any>): string[] {
  const months = new Set<string>();
  const addParsed = (raw: any) => {
    if (!raw) return;
    if (typeof raw === 'object' && typeof raw.toDate === 'function') {
      try {
        const d = raw.toDate();
        if (d && !isNaN(d.getTime())) {
          months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        }
      } catch {}
      return;
    }
    const str = String(raw).trim();
    if (!str) return;
    const isoMatch = str.match(/^(\d{4})-(\d{2})/);
    if (isoMatch) {
      months.add(`${isoMatch[1]}-${isoMatch[2]}`);
      return;
    }
    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmyMatch) {
      months.add(`${dmyMatch[3]}-${String(Number(dmyMatch[2])).padStart(2, '0')}`);
      return;
    }
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      months.add(`${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`);
    }
  };
  addParsed(inv.periodStartDate);
  addParsed(inv.periodEndDate);
  addParsed(inv.invoiceDate);
  addParsed(inv.tranDate);
  if (typeof inv.billingMonth === 'string' && /^\d{4}-\d{2}$/.test(inv.billingMonth)) {
    months.add(inv.billingMonth);
  }
  return Array.from(months);
}

export async function POST(req: NextRequest) {
  try {
    const caller = await authorizeUndoCaller(req);
    if (!caller) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: Admin, Superadmin, or Finance Manager access is required to undo invoicing completion.',
        },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = UndoCompletionSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          success: false,
          error: parsed.error.issues[0]?.message || 'Invalid request payload.',
        },
        { status: 400 }
      );
    }

    const { franchiseeName, billingMonth, reason } = parsed.data;
    const db = getFirestore(adminApp);
    const completionDocId = buildCompletionDocId(franchiseeName, billingMonth);
    const completionRef = db.collection('franchisee_invoicing_completions').doc(completionDocId);
    const completionSnap = await completionRef.get();

    const docsToDelete = completionSnap.exists
      ? [completionSnap]
      : (
          await db
            .collection('franchisee_invoicing_completions')
            .where('billingMonth', '==', billingMonth)
            .where('franchiseeName', '==', franchiseeName)
            .get()
        ).docs;

    if (docsToDelete.length === 0) {
      return NextResponse.json(
        {
          success: false,
          error: `No completion record found for ${franchiseeName} (${billingMonth}).`,
        },
        { status: 404 }
      );
    }

    const primaryCompletionData = docsToDelete[0].data() || {};
    const resolvedFranchiseeName = String(
      primaryCompletionData.franchiseeName || franchiseeName
    ).trim();

    // Delete completion document(s)
    await Promise.all(docsToDelete.map((doc) => doc.ref.delete()));

    // Unlock all invoices for this territory & billingMonth
    let unlockedInvoicesCount = 0;
    try {
      const targetCompanyIds = new Set<string>();
      if (resolvedFranchiseeName && resolvedFranchiseeName !== 'All Territories') {
        const compSnap = await db
          .collection('companies')
          .where('franchisee', '==', resolvedFranchiseeName)
          .select()
          .get();
        compSnap.docs.forEach((d) => targetCompanyIds.add(d.id));
      }

      const idList = Array.from(targetCompanyIds);
      const UNLOCK_BATCH_SIZE = 40;
      for (let i = 0; i < idList.length; i += UNLOCK_BATCH_SIZE) {
        const chunk = idList.slice(i, i + UNLOCK_BATCH_SIZE);
        await Promise.all(
          chunk.map(async (cid) => {
            const invSnap = await db
              .collection('companies')
              .doc(cid)
              .collection('invoices')
              .get()
              .catch(() => null);
            if (!invSnap || invSnap.empty) return;

            const lockedDocs = invSnap.docs.filter((d) => {
              const data = d.data() || {};
              if (data.lockedBillingMonth === billingMonth) return true;
              if (data.isLocked === true) {
                return extractBillingYearMonthsFromInvoice(data).includes(billingMonth);
              }
              return false;
            });
            if (lockedDocs.length === 0) return;

            const batch = db.batch();
            for (const d of lockedDocs) {
              batch.update(d.ref, {
                isLocked: FieldValue.delete(),
                lockedAt: FieldValue.delete(),
                lockedBy: FieldValue.delete(),
                lockedBillingMonth: FieldValue.delete(),
              });
              unlockedInvoicesCount++;
            }
            await batch.commit();
            await Promise.all(
              lockedDocs.map((d) =>
                logInvoiceActivity(db, {
                  companyId: cid,
                  invoiceId: d.id,
                  type: 'Monthly Completion',
                  source: 'monthly_completion',
                  notes: `Invoice unlocked after reversing monthly completion for ${billingMonth}.`,
                  changes: [{ field: 'isLocked', label: 'Locked', oldValue: 'Yes', newValue: 'No' }],
                  author: caller.name,
                  authorEmail: caller.email || undefined,
                  authorUid: caller.uid,
                })
              )
            );
          })
        );
      }
    } catch (unlockErr) {
      console.warn('[POST /api/invoices/completions/undo] Invoice unlocking warning:', unlockErr);
    }

    const nowIso = new Date().toISOString();

    // Write audit log
    try {
      await db.collection('audit_logs').add({
        action: 'INVOICING_COMPLETION_UNDONE',
        franchiseeName: resolvedFranchiseeName,
        franchiseeId: primaryCompletionData.franchiseeId || null,
        billingMonth,
        billingMonthLabel: primaryCompletionData.billingMonthLabel || billingMonth,
        completionId: docsToDelete[0].id,
        unlockedInvoicesCount,
        reason: reason || null,
        previousCompletion: {
          submittedByUid: primaryCompletionData.submittedByUid || null,
          submittedByName: primaryCompletionData.submittedByName || null,
          submittedByEmail: primaryCompletionData.submittedByEmail || null,
          completedAt: primaryCompletionData.completedAt || null,
          invoicedCustomersCount: primaryCompletionData.invoicedCustomersCount ?? null,
          totalSignedCustomers: primaryCompletionData.totalSignedCustomers ?? null,
          totalInvoicedAmount: primaryCompletionData.totalInvoicedAmount ?? null,
        },
        performedByUid: caller.uid,
        performedByName: caller.name,
        performedByEmail: caller.email,
        timestamp: nowIso,
        createdAt: FieldValue.serverTimestamp(),
        success: true,
      });
    } catch (auditErr) {
      console.warn('[POST /api/invoices/completions/undo] Failed to write audit log:', auditErr);
    }

    return NextResponse.json({
      success: true,
      completionId: docsToDelete[0].id,
      franchiseeName: resolvedFranchiseeName,
      billingMonth,
      unlockedInvoicesCount,
      undoneByName: caller.name,
      undoneAt: nowIso,
    });
  } catch (error: any) {
    console.error('[POST /api/invoices/completions/undo] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to undo invoicing completion.' },
      { status: 500 }
    );
  }
}
