import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  buildRtaInvoicePayload,
  isInvoiceEligibleForRtaSync,
} from '@/lib/rta-invoice-sync-helper';

const RTA_INVOICES_API_URL = 'https://app.mailplus.com.au/api/v2/invoices';

export interface SyncRtaInvoicesOptions {
  limit?: number;
  scanLimit?: number;
  pageSize?: number;
  dryRun?: boolean;
  concurrency?: number;
}

export interface SyncRtaInvoicesResult {
  scanned: number;
  eligible: number;
  totalEligible: number;
  hasMore: boolean;
  synced: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
  syncedDocIds: string[];
  errors: Array<{ docId: string; path: string; error: string }>;
}

interface GroupedInvoiceTarget {
  docId: string;
  data: Record<string, unknown>;
  isCompanyDoc: boolean;
  alreadySynced: boolean;
  refs: FirebaseFirestore.DocumentReference[];
}

function getRtaGeneralApiKey(): string | undefined {
  return (
    process.env.GENERAL_API_KEY ||
    process.env.RTA_GENERAL_API_KEY ||
    process.env.MAILPLUS_GENERAL_API_KEY
  );
}

/**
 * Scans Firestore `invoices` subcollections, sends unsynced invoices to the RTA
 * Invoices API v2, and marks synced documents with `rtaSynced: true` so they are
 * never recreated on subsequent runs.
 */
export async function syncUnsyncedInvoicesToRta(
  options: SyncRtaInvoicesOptions = {}
): Promise<SyncRtaInvoicesResult> {
  const limit = Math.max(1, Math.min(5000, options.limit ?? 1000));
  const scanLimit =
    options.scanLimit !== undefined && options.scanLimit > 0
      ? Math.max(limit, Math.min(200000, options.scanLimit))
      : Number.POSITIVE_INFINITY;
  const pageSize = Math.max(100, Math.min(2000, options.pageSize ?? 1000));
  const concurrency = Math.max(1, Math.min(25, options.concurrency ?? 15));
  const dryRun = Boolean(options.dryRun);

  const apiKey = getRtaGeneralApiKey();
  if (!dryRun && !apiKey) {
    throw new Error('Missing GENERAL_API_KEY environment variable for RTA invoice sync.');
  }

  const db = getFirestore(adminApp);

  // Deduplicate mirrored docs across companies/{id}/invoices and leads/{id}/invoices
  const grouped = new Map<string, GroupedInvoiceTarget>();
  let scanned = 0;

  const processDocs = (docs: FirebaseFirestore.QueryDocumentSnapshot[]) => {
    for (const docSnap of docs) {
      scanned++;
      const docId = docSnap.id;
      const data = (docSnap.data() || {}) as Record<string, unknown>;
      const isCompanyDoc = docSnap.ref.path.startsWith('companies/');
      const docAlreadySynced = !isInvoiceEligibleForRtaSync(data);

      const existing = grouped.get(docId);
      if (!existing) {
        grouped.set(docId, {
          docId,
          data: docAlreadySynced ? {} : data,
          isCompanyDoc,
          alreadySynced: docAlreadySynced,
          refs: docAlreadySynced ? [] : [docSnap.ref],
        });
      } else if (existing.alreadySynced || docAlreadySynced) {
        existing.alreadySynced = true;
        existing.data = {};
        existing.refs = [];
      } else {
        existing.refs.push(docSnap.ref);
        if (isCompanyDoc && !existing.isCompanyDoc) {
          existing.data = data;
          existing.isCompanyDoc = true;
        }
      }
    }
  };

  let useOrderedQuery = true;
  let lastDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;

  while (scanned < scanLimit) {
    const remainingBudget = Number.isFinite(scanLimit) ? scanLimit - scanned : pageSize;
    const batchLimit = Math.min(pageSize, remainingBudget);
    if (batchLimit <= 0) break;

    let docs: FirebaseFirestore.QueryDocumentSnapshot[];
    if (useOrderedQuery) {
      try {
        let query = db
          .collectionGroup('invoices')
          .orderBy('invoiceDate', 'desc')
          .limit(batchLimit);
        if (lastDoc) {
          query = query.startAfter(lastDoc);
        }
        const snap = await query.get();
        docs = snap.docs;
      } catch (err) {
        console.warn('[RTA Invoice Sync] Ordered collectionGroup query failed, falling back:', err);
        useOrderedQuery = false;
        lastDoc = undefined;
        grouped.clear();
        scanned = 0;
        continue;
      }
    } else {
      let query = db.collectionGroup('invoices').limit(batchLimit);
      if (lastDoc) {
        query = query.startAfter(lastDoc);
      }
      const fallbackSnap = await query.get();
      docs = fallbackSnap.docs;
    }

    if (docs.length === 0) break;
    processDocs(docs);
    lastDoc = docs[docs.length - 1];
    if (docs.length < batchLimit) break;
  }

  const eligibleTargets: GroupedInvoiceTarget[] = [];
  let totalEligible = 0;
  let skipped = 0;

  for (const target of grouped.values()) {
    if (target.alreadySynced) {
      skipped++;
      continue;
    }
    totalEligible++;
    if (eligibleTargets.length < limit) {
      eligibleTargets.push(target);
    }
  }

  const hasMore = totalEligible > eligibleTargets.length;

  if (dryRun) {
    return {
      scanned,
      eligible: eligibleTargets.length,
      totalEligible,
      hasMore,
      synced: 0,
      skipped,
      failed: 0,
      dryRun: true,
      syncedDocIds: eligibleTargets.map((t) => t.docId),
      errors: [],
    };
  }

  let synced = 0;
  let failed = 0;
  const syncedDocIds: string[] = [];
  const errors: Array<{ docId: string; path: string; error: string }> = [];

  for (let i = 0; i < eligibleTargets.length; i += concurrency) {
    const chunk = eligibleTargets.slice(i, i + concurrency);

    await Promise.all(
      chunk.map(async (target) => {
        const nowIso = new Date().toISOString();
        const primaryPath = target.refs[0]?.path || target.docId;

        try {
          const payload = buildRtaInvoicePayload(target.docId, target.data);
          const response = await fetch(RTA_INVOICES_API_URL, {
            method: 'POST',
            headers: {
              'GENERAL-API-KEY': apiKey as string,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify([payload]),
          });

          if (!response.ok) {
            const responseText = await response.text().catch(() => '');
            throw new Error(
              `HTTP ${response.status} ${response.statusText}${responseText ? `: ${responseText.slice(0, 300)}` : ''}`
            );
          }

          await Promise.all(
            target.refs.map((ref) =>
              ref.set(
                {
                  rtaSynced: true,
                  rtaSyncedAt: nowIso,
                  rtaSyncStatus: 'synced',
                  rtaSyncError: null,
                },
                { merge: true }
              )
            )
          );

          synced++;
          syncedDocIds.push(target.docId);
        } catch (err: any) {
          const errorMessage = String(err?.message || err || 'Unknown RTA sync error').slice(0, 500);
          failed++;
          errors.push({
            docId: target.docId,
            path: primaryPath,
            error: errorMessage,
          });

          await Promise.all(
            target.refs.map((ref) =>
              ref
                .set(
                  {
                    rtaSyncStatus: 'error',
                    rtaSyncError: errorMessage,
                    rtaLastAttemptAt: nowIso,
                    rtaSyncAttempts: FieldValue.increment(1),
                  },
                  { merge: true }
                )
                .catch(() => {})
            )
          );
        }
      })
    );
  }

  return {
    scanned,
    eligible: eligibleTargets.length,
    totalEligible,
    hasMore,
    synced,
    skipped,
    failed,
    dryRun: false,
    syncedDocIds,
    errors,
  };
}
