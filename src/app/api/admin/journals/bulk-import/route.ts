import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS, isFranchiseeRole } from '@/lib/lead-permissions';
import type { ManualJournalEntry } from '@/lib/accounting-types';
import type { JournalImportGroup } from '@/lib/journal-import-utils';
import { invalidateManualJournalCache } from '@/lib/financial-reporting-server';
import { buildFullDocRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLES = new Set([
  'admin',
  'owner',
  'finance',
  'debt management',
  'debt_management',
  'finance_manager',
  'manager',
]);

async function isAuthorizedRequest(req: NextRequest): Promise<{
  authorized: boolean;
  uid?: string;
  email?: string;
}> {
  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return { authorized: false };
  }
  const token = authHeader.slice(7).trim();
  if (!token) return { authorized: false };

  try {
    const decoded = await adminApp.auth().verifyIdToken(token);
    const uid = decoded.uid;
    if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) {
      return { authorized: false };
    }
    if (SUPER_ADMIN_UIDS.includes(uid)) {
      return { authorized: true, uid, email: decoded.email };
    }
    const userDoc = await adminApp.firestore().collection('users').doc(uid).get();
    const userData = userDoc.data() || {};
    const role = String(userData.activeRole || userData.role || '').toLowerCase().trim();
    if (isFranchiseeRole(userData) && !['admin', 'owner', 'finance', 'debt management', 'debt_management', 'finance_manager'].includes(role)) {
      return { authorized: false };
    }
    if (ALLOWED_ROLES.has(role)) {
      return { authorized: true, uid, email: decoded.email };
    }
    return { authorized: false };
  } catch {
    return { authorized: false };
  }
}

function round2(n: number): number {
  return Number((Number.isFinite(n) ? n : 0).toFixed(2));
}

export async function POST(req: NextRequest) {
  const auth = await isAuthorizedRequest(req);
  if (!auth.authorized) {
    return NextResponse.json(
      { success: false, error: 'Unauthorized: Admin or Finance access required.' },
      { status: 403 }
    );
  }

  try {
    const body = await req.json();
    const groups: JournalImportGroup[] = Array.isArray(body?.groups) ? body.groups : [];
    if (groups.length === 0) {
      return NextResponse.json(
        { success: false, error: 'No journal entries provided.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();
    const nowIso = new Date().toISOString();
    const touchedMonths = new Set<string>();
    let totalLines = 0;
    let totalDebit = 0;
    let totalCredit = 0;
    let createdCount = 0;
    let updatedCount = 0;
    const operations: GenericRevertOperation[] = [];

    const BATCH_LIMIT = 400;
    for (let i = 0; i < groups.length; i += BATCH_LIMIT) {
      const chunk = groups.slice(i, i + BATCH_LIMIT);
      const validGroups = chunk.filter((g) => g.deterministicId && g.entryDate);
      const refs = validGroups.map((g) => db.collection('manual_journal_entries').doc(g.deterministicId));
      const existingSnaps = refs.length > 0 ? await db.getAll(...refs) : [];
      const existingByPath = new Map<string, Record<string, any>>();
      existingSnaps.forEach((snap) => {
        if (snap.exists) {
          existingByPath.set(snap.ref.path, snap.data() || {});
        }
      });

      const batch = db.batch();

      for (const g of validGroups) {
        const lines = Array.isArray(g.lines) ? g.lines : [];
        const docDebit = round2(lines.reduce((s, l) => s + Number(l.debit || 0), 0));
        const docCredit = round2(lines.reduce((s, l) => s + Number(l.credit || 0), 0));
        const netImpact = round2(docCredit - docDebit);
        const entryMonth =
          g.entryMonth && /^\d{4}-\d{2}$/.test(g.entryMonth)
            ? g.entryMonth
            : g.entryDate.slice(0, 7);

        if (entryMonth) touchedMonths.add(entryMonth);

        const docData: ManualJournalEntry = {
          id: g.deterministicId,
          internalId: String(g.internalId || g.deterministicId),
          documentNumber: String(g.documentNumber || g.internalId || g.deterministicId),
          entryDate: g.entryDate,
          entryMonth,
          status: String(g.status || 'Posted'),
          headerMemo: String(g.headerMemo || ''),
          ...(g.journalMapping ? { journalMapping: g.journalMapping } : {}),
          totalDebit: docDebit,
          totalCredit: docCredit,
          netImpact,
          lineCount: lines.length,
          lines,
          hiddenFromFranchisees: true,
          source: 'csv_journal_import',
          importedBy: auth.email || auth.uid || 'system',
          createdAt: nowIso,
          updatedAt: nowIso,
        };

        const ref = db.collection('manual_journal_entries').doc(g.deterministicId);
        const existingDoc = existingByPath.get(ref.path);
        if (existingDoc) updatedCount++;
        else createdCount++;
        operations.push(buildFullDocRevertOp(ref.path, existingDoc));
        batch.set(ref, docData, { merge: true });

        totalLines += lines.length;
        totalDebit = round2(totalDebit + docDebit);
        totalCredit = round2(totalCredit + docCredit);
      }

      await batch.commit();
    }

    invalidateManualJournalCache(Array.from(touchedMonths));

    const batchId = await recordImportBatch({
      importType: 'journals',
      fileName: String(body?.fileName || '').trim() || 'journals_import.csv',
      importedBy: auth.email || auth.uid || 'system',
      importedByEmail: auth.email || null,
      importedByUid: auth.uid || 'system',
      summary: {
        totalRows: groups.length,
        created: createdCount,
        updated: updatedCount,
        totalLines,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      batchId,
      importedCount: groups.length,
      totalLines,
      totalDebit,
      totalCredit,
      months: Array.from(touchedMonths).sort(),
    });
  } catch (err: any) {
    console.error('Error in POST /api/admin/journals/bulk-import:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to import journal entries' },
      { status: 500 }
    );
  }
}
