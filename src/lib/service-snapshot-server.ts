import { adminApp } from '@/lib/firebase-admin';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { sanitizeForApiLog } from '@/lib/external-api-logger';
import { calculateMonthlyValue } from '@/lib/mrr';

const db = getFirestore(adminApp);

export interface ServiceStateSnapshot {
  services: any[];
  products: any[];
  monthlyValue: number;
  mrr: number;
  estimatedMrr: number;
  lastServiceChangeDate: string | null;
  customerStatus: string | null;
}

export interface ServiceSnapshotRecord {
  id?: string;
  companyId: string;
  collection: 'companies' | 'leads';
  source: string;
  route: string;
  method: string;
  mode?: string | null;
  actor?: string | null;
  before: ServiceStateSnapshot;
  after: {
    services: any[];
    monthlyValue: number;
    mrr: number;
    estimatedMrr: number;
  };
  createdAtIso: string;
  revertedAt: string | null;
  revertedBy: string | null;
  revertedByUid: string | null;
}

/**
 * Extracts a normalized service state snapshot from a Firestore company/lead document.
 */
export function extractServiceStateSnapshot(
  docData: Record<string, any> | null | undefined
): ServiceStateSnapshot {
  const services = Array.isArray(docData?.services) ? docData.services : [];
  const products = Array.isArray(docData?.products) ? docData.products : [];
  const fallbackMrr = calculateMonthlyValue(
    { services, customerStatus: docData?.customerStatus || 'Won' },
    true
  );

  const monthlyValue =
    typeof docData?.monthlyValue === 'number' ? docData.monthlyValue : fallbackMrr;
  const mrr = typeof docData?.mrr === 'number' ? docData.mrr : monthlyValue;
  const estimatedMrr =
    typeof docData?.estimatedMrr === 'number' ? docData.estimatedMrr : mrr;

  return {
    services: sanitizeForApiLog(services) as any[],
    products: sanitizeForApiLog(products) as any[],
    monthlyValue,
    mrr,
    estimatedMrr,
    lastServiceChangeDate: docData?.lastServiceChangeDate
      ? String(docData.lastServiceChangeDate)
      : null,
    customerStatus: docData?.customerStatus ? String(docData.customerStatus) : null,
  };
}

/**
 * Builds an immutable service snapshot payload for persistence.
 */
export function buildServiceSnapshotPayload(params: {
  companyId: string;
  collection: 'companies' | 'leads';
  source: string;
  route: string;
  method: string;
  mode?: string | null;
  actor?: string | null;
  beforeDoc: Record<string, any> | null | undefined;
  afterServices: any[];
  afterMrr?: number;
  createdAtIso?: string;
}): ServiceSnapshotRecord {
  const before = extractServiceStateSnapshot(params.beforeDoc);
  const afterServices = sanitizeForApiLog(
    Array.isArray(params.afterServices) ? params.afterServices : []
  ) as any[];
  const computedAfterMrr =
    typeof params.afterMrr === 'number'
      ? params.afterMrr
      : calculateMonthlyValue({ services: afterServices, customerStatus: 'Won' }, true);

  return {
    companyId: String(params.companyId).trim(),
    collection: params.collection,
    source: params.source,
    route: params.route,
    method: params.method,
    mode: params.mode ?? null,
    actor: params.actor ?? null,
    before,
    after: {
      services: afterServices,
      monthlyValue: computedAfterMrr,
      mrr: computedAfterMrr,
      estimatedMrr: computedAfterMrr,
    },
    createdAtIso: params.createdAtIso || new Date().toISOString(),
    revertedAt: null,
    revertedBy: null,
    revertedByUid: null,
  };
}

/**
 * Records a before/after service snapshot under `{collection}/{companyId}/service_snapshots`.
 * Never throws so callers never fail on audit logging.
 */
export async function recordServiceSnapshotServer(params: {
  companyId: string;
  collection: 'companies' | 'leads';
  source: string;
  route: string;
  method: string;
  mode?: string | null;
  actor?: string | null;
  beforeDoc: Record<string, any> | null | undefined;
  afterServices: any[];
  afterMrr?: number;
}): Promise<string | null> {
  try {
    const payload = buildServiceSnapshotPayload(params);
    const ref = await db
      .collection(params.collection)
      .doc(payload.companyId)
      .collection('service_snapshots')
      .add({
        ...payload,
        createdAt: FieldValue.serverTimestamp(),
      });
    return ref.id;
  } catch (err) {
    console.warn('[Service Snapshot] Failed to record snapshot:', err);
    return null;
  }
}

/**
 * Lists recent service snapshots for a company (newest first).
 */
export async function listServiceSnapshotsServer(
  companyId: string,
  limitCount = 25
): Promise<{ collection: 'companies' | 'leads' | null; snapshots: ServiceSnapshotRecord[] }> {
  const cleanId = String(companyId).trim();
  const compRef = db.collection('companies').doc(cleanId);
  const compSnap = await compRef.get();
  const targetCollection: 'companies' | 'leads' | null = compSnap.exists
    ? 'companies'
    : (await db.collection('leads').doc(cleanId).get()).exists
      ? 'leads'
      : null;

  if (!targetCollection) {
    return { collection: null, snapshots: [] };
  }

  const snap = await db
    .collection(targetCollection)
    .doc(cleanId)
    .collection('service_snapshots')
    .orderBy('createdAtIso', 'desc')
    .limit(Math.min(Math.max(limitCount, 1), 100))
    .get();

  const snapshots = snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<ServiceSnapshotRecord, 'id'>),
  }));

  return { collection: targetCollection, snapshots };
}

/**
 * Reverts a company's live `services` and MRR fields back to a snapshot's `before` state.
 * Supports `snapshotId`, `beforeTimestamp` (rolls back to the state just before that ISO timestamp),
 * or defaults to the latest un-reverted snapshot.
 */
export async function revertCompanyServiceSnapshotServer(params: {
  companyId: string;
  snapshotId?: string;
  beforeTimestamp?: string;
  revertedBy: string;
  revertedByUid: string;
  dryRun?: boolean;
}): Promise<{
  success: boolean;
  dryRun: boolean;
  companyId: string;
  collection: 'companies' | 'leads';
  snapshotId: string;
  before: ServiceStateSnapshot;
  current: ServiceStateSnapshot;
  revertSnapshotId: string | null;
}> {
  const cleanId = String(params.companyId).trim();
  const compRef = db.collection('companies').doc(cleanId);
  const leadRef = db.collection('leads').doc(cleanId);
  const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

  const primaryCollection: 'companies' | 'leads' | null = compSnap.exists
    ? 'companies'
    : leadSnap.exists
      ? 'leads'
      : null;

  if (!primaryCollection) {
    throw new Error(`Company/lead "${cleanId}" not found.`);
  }

  const primaryRef = primaryCollection === 'companies' ? compRef : leadRef;
  const primaryData = (primaryCollection === 'companies' ? compSnap.data() : leadSnap.data()) || {};
  const snapshotsCol = primaryRef.collection('service_snapshots');

  let targetSnapDoc: FirebaseFirestore.DocumentSnapshot | null = null;

  if (params.snapshotId) {
    const docSnap = await snapshotsCol.doc(params.snapshotId.trim()).get();
    if (!docSnap.exists) {
      throw new Error(`Snapshot "${params.snapshotId}" not found for ${primaryCollection}/${cleanId}.`);
    }
    targetSnapDoc = docSnap;
  } else {
    const recentSnap = await snapshotsCol.orderBy('createdAtIso', 'desc').limit(50).get();
    const candidates = recentSnap.docs.filter((d) => !d.data()?.revertedAt);

    if (params.beforeTimestamp) {
      const targetMs = Date.parse(params.beforeTimestamp);
      if (Number.isNaN(targetMs)) {
        throw new Error(`Invalid beforeTimestamp: "${params.beforeTimestamp}".`);
      }
      // Find the earliest un-reverted snapshot created at or after `beforeTimestamp`
      // so restoring its `before` state rolls back to just before `beforeTimestamp`.
      const atOrAfter = candidates
        .filter((d) => Date.parse(String(d.data()?.createdAtIso || '')) >= targetMs)
        .sort((a, b) =>
          String(a.data()?.createdAtIso || '').localeCompare(String(b.data()?.createdAtIso || ''))
        );
      targetSnapDoc = atOrAfter[0] || null;
    } else {
      targetSnapDoc = candidates[0] || null;
    }
  }

  if (!targetSnapDoc || !targetSnapDoc.exists) {
    throw new Error(`No matching un-reverted service snapshot found for ${primaryCollection}/${cleanId}.`);
  }

  const snapData = targetSnapDoc.data() as ServiceSnapshotRecord;
  const currentState = extractServiceStateSnapshot(primaryData);
  const restoreState = snapData.before;

  if (params.dryRun) {
    return {
      success: true,
      dryRun: true,
      companyId: cleanId,
      collection: primaryCollection,
      snapshotId: targetSnapDoc.id,
      before: restoreState,
      current: currentState,
      revertSnapshotId: null,
    };
  }

  const nowIso = new Date().toISOString();
  const restoreUpdates: Record<string, any> = {
    services: restoreState.services,
    monthlyValue: restoreState.monthlyValue,
    mrr: restoreState.mrr,
    estimatedMrr: restoreState.estimatedMrr,
    serviceChangeRequested: false,
    updatedAt: nowIso,
  };
  if (restoreState.lastServiceChangeDate !== undefined) {
    restoreUpdates.lastServiceChangeDate = restoreState.lastServiceChangeDate;
  }
  if (Array.isArray(restoreState.products) && restoreState.products.length > 0) {
    restoreUpdates.products = restoreState.products;
  }

  // Record a snapshot of the revert itself so even a revert is reversible
  const revertSnapshotId = await recordServiceSnapshotServer({
    companyId: cleanId,
    collection: primaryCollection,
    source: 'Admin Revert',
    route: '/api/admin/companies/[id]/revert-services',
    method: 'POST',
    actor: params.revertedBy,
    beforeDoc: primaryData,
    afterServices: restoreState.services,
    afterMrr: restoreState.mrr,
  });

  await primaryRef.update(restoreUpdates);

  // Sync secondary collection if both exist
  if (primaryCollection === 'companies' && leadSnap.exists) {
    await leadRef.update(restoreUpdates).catch(() => {});
  } else if (primaryCollection === 'leads' && compSnap.exists) {
    await compRef.update(restoreUpdates).catch(() => {});
  }

  await targetSnapDoc.ref.update({
    revertedAt: nowIso,
    revertedBy: params.revertedBy,
    revertedByUid: params.revertedByUid,
  });

  await primaryRef.collection('activity').add({
    type: 'Update',
    date: nowIso,
    createdAt: nowIso,
    author: params.revertedBy,
    notes: `Reverted live services & MRR to snapshot ${targetSnapDoc.id} (from ${snapData.createdAtIso}). Restored ${restoreState.services.length} service(s), MRR $${restoreState.mrr.toFixed(2)}.`,
  }).catch(() => {});

  return {
    success: true,
    dryRun: false,
    companyId: cleanId,
    collection: primaryCollection,
    snapshotId: targetSnapDoc.id,
    before: restoreState,
    current: currentState,
    revertSnapshotId,
  };
}
