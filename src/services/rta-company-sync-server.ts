import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  buildRtaCompanyPayload,
  isCompanyEligibleForRtaSync,
} from '@/lib/rta-company-sync-helper';

const RTA_COMPANIES_API_URL = 'https://app.mailplus.com.au/api/v2/companies';

export interface SyncRtaCompaniesOptions {
  limit?: number;
  dryRun?: boolean;
  concurrency?: number;
}

export interface SyncRtaCompaniesResult {
  scanned: number;
  eligible: number;
  totalEligible: number;
  hasMore: boolean;
  synced: number;
  skipped: number;
  failed: number;
  dryRun: boolean;
  syncedDocIds: string[];
  errors: Array<{ docId: string; error: string }>;
}

interface CompanyTarget {
  docId: string;
  data: Record<string, unknown>;
  ref: FirebaseFirestore.DocumentReference;
}

function getRtaGeneralApiKey(): string {
  return (
    process.env.GENERAL_API_KEY ||
    process.env.RTA_GENERAL_API_KEY ||
    process.env.MAILPLUS_GENERAL_API_KEY ||
    '708aa067-d67d-73e6-8967-66786247f5d7'
  );
}

/**
 * Scans Firestore `companies` for currently Signed records that have not yet
 * been synced to RTA, sends them to `POST /api/v2/companies`, and marks them
 * with `rtaSynced: true` so they are never recreated on subsequent runs.
 */
export async function syncSignedCompaniesToRta(
  options: SyncRtaCompaniesOptions = {}
): Promise<SyncRtaCompaniesResult> {
  const limit = Math.max(1, Math.min(5000, options.limit ?? 500));
  const concurrency = Math.max(1, Math.min(25, options.concurrency ?? 10));
  const dryRun = Boolean(options.dryRun);
  const apiKey = getRtaGeneralApiKey();

  const db = getFirestore(adminApp);

  const [byCustomerStatus, byNetsuiteStatus] = await Promise.all([
    db.collection('companies').where('customerStatus', '==', 'Signed').get(),
    db.collection('companies').where('netsuiteLeadStatus', '==', 'Customer - Signed').get(),
  ]);

  const uniqueDocs = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
  for (const docSnap of [...byCustomerStatus.docs, ...byNetsuiteStatus.docs]) {
    if (!uniqueDocs.has(docSnap.id)) {
      uniqueDocs.set(docSnap.id, docSnap);
    }
  }

  const scanned = uniqueDocs.size;
  const eligibleTargets: CompanyTarget[] = [];
  let totalEligible = 0;
  let skipped = 0;

  for (const docSnap of uniqueDocs.values()) {
    const data = (docSnap.data() || {}) as Record<string, unknown>;
    if (!isCompanyEligibleForRtaSync(data)) {
      skipped++;
      continue;
    }

    totalEligible++;
    if (eligibleTargets.length < limit) {
      eligibleTargets.push({
        docId: docSnap.id,
        data,
        ref: docSnap.ref,
      });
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
  const errors: Array<{ docId: string; error: string }> = [];

  for (let i = 0; i < eligibleTargets.length; i += concurrency) {
    const chunk = eligibleTargets.slice(i, i + concurrency);

    await Promise.all(
      chunk.map(async (target) => {
        const nowIso = new Date().toISOString();
        try {
          const payload = buildRtaCompanyPayload(target.docId, target.data);
          const response = await fetch(RTA_COMPANIES_API_URL, {
            method: 'POST',
            headers: {
              'GENERAL-API-KEY': apiKey,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify([payload]),
          });

          const responseText = await response.text().catch(() => '');
          if (!response.ok) {
            throw new Error(
              `HTTP ${response.status} ${response.statusText}${responseText ? `: ${responseText.slice(0, 300)}` : ''}`
            );
          }

          let rtaId: number | string | undefined;
          try {
            const parsed = JSON.parse(responseText);
            if (Array.isArray(parsed) && parsed[0]?.id !== undefined) {
              rtaId = parsed[0].id;
            }
          } catch {
            // Non-JSON or empty 2xx body is fine
          }

          const updateFields: Record<string, unknown> = {
            rtaSynced: true,
            rtaSyncedAt: nowIso,
            rtaSyncStatus: 'synced',
            rtaSyncError: null,
          };
          if (rtaId !== undefined) {
            updateFields.rtaId = rtaId;
          }

          await target.ref.set(updateFields, { merge: true });

          synced++;
          syncedDocIds.push(target.docId);
        } catch (err: any) {
          const errorMessage = String(err?.message || err || 'Unknown RTA sync error').slice(0, 500);
          failed++;
          errors.push({
            docId: target.docId,
            error: errorMessage,
          });

          await target.ref
            .set(
              {
                rtaSyncStatus: 'error',
                rtaSyncError: errorMessage,
                rtaLastAttemptAt: nowIso,
                rtaSyncAttempts: FieldValue.increment(1),
              },
              { merge: true }
            )
            .catch(() => {});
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
