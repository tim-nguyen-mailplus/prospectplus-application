import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { sanitizeForApiLog } from '@/lib/external-api-logger';

const db = getFirestore(adminApp);

const RETENTION_DAYS = 90;
const IGNORED_DIFF_KEYS = new Set(['updatedAt', 'searchKeywords']);

export interface FieldDiff {
  before: unknown;
  after: unknown;
}

export interface RecordDocumentRevisionParams {
  collection: 'companies' | 'leads';
  docId: string;
  beforeData: Record<string, any>;
  updatePayload: Record<string, any>;
  route: string;
  method: string;
  source: string;
  actor?: string;
}

function normalizeForComparison(value: unknown): unknown {
  if (value === undefined) return null;
  if (value && typeof value === 'object' && typeof (value as any).toDate === 'function') {
    return (value as any).toDate().toISOString();
  }
  return sanitizeForApiLog(value);
}

/**
 * Computes field-level { before, after } diffs for keys present in updatePayload.
 */
export function computeChangedFields(
  beforeData: Record<string, any>,
  updatePayload: Record<string, any>
): Record<string, FieldDiff> {
  const diffs: Record<string, FieldDiff> = {};

  for (const [key, rawAfter] of Object.entries(updatePayload)) {
    if (IGNORED_DIFF_KEYS.has(key)) continue;
    if (rawAfter === undefined) continue;

    const beforeVal = normalizeForComparison(beforeData?.[key]);
    const isDeleteSentinel =
      rawAfter &&
      typeof rawAfter === 'object' &&
      rawAfter.constructor?.name === 'DeleteTransform';
    const afterVal = isDeleteSentinel ? null : normalizeForComparison(rawAfter);

    if (JSON.stringify(beforeVal) !== JSON.stringify(afterVal)) {
      diffs[key] = { before: beforeVal, after: afterVal };
    }
  }

  return diffs;
}

/**
 * Records a pre-write revision snapshot under `<collection>/<docId>/revisions`
 * so any API mutation can be audited and reverted without relying on PITR.
 */
export async function recordDocumentRevision(
  params: RecordDocumentRevisionParams
): Promise<string | null> {
  try {
    const {
      collection,
      docId,
      beforeData,
      updatePayload,
      route,
      method,
      source,
      actor = source,
    } = params;

    const changedFields = computeChangedFields(beforeData, updatePayload);
    if (Object.keys(changedFields).length === 0) {
      return null;
    }

    const now = new Date();
    const expiresAt = Timestamp.fromMillis(
      now.getTime() + RETENTION_DAYS * 24 * 60 * 60 * 1000
    );
    const sanitizedBefore = sanitizeForApiLog(beforeData) as Record<string, unknown>;

    const revRef = await db
      .collection(collection)
      .doc(docId)
      .collection('revisions')
      .add({
        collection,
        docId,
        route,
        method: method.toUpperCase(),
        source,
        actor,
        changedKeys: Object.keys(changedFields),
        changedFields,
        beforeSnapshot: sanitizedBefore,
        createdAt: FieldValue.serverTimestamp(),
        createdAtIso: now.toISOString(),
        expiresAt,
        revertedAt: null,
        revertedBy: null,
      });

    return revRef.id;
  } catch (err) {
    console.warn('[DocumentRevision] Failed to record revision:', err);
    return null;
  }
}

export interface RevertDocumentRevisionParams {
  collection: 'companies' | 'leads';
  docId: string;
  revisionId: string;
  actor: string;
  fields?: string[];
}

export async function revertDocumentRevision(params: RevertDocumentRevisionParams): Promise<{
  revertedKeys: string[];
  mode: 'full' | 'partial';
  revertRevisionId: string | null;
}> {
  const { collection, docId, revisionId, actor, fields } = params;
  const docRef = db.collection(collection).doc(docId);
  const revRef = docRef.collection('revisions').doc(revisionId);

  const [docSnap, revSnap] = await Promise.all([docRef.get(), revRef.get()]);
  if (!docSnap.exists) {
    throw new Error(`${collection}/${docId} not found`);
  }
  if (!revSnap.exists) {
    throw new Error(`Revision ${revisionId} not found for ${collection}/${docId}`);
  }

  const revData = revSnap.data() || {};
  const beforeSnapshot = (revData.beforeSnapshot || {}) as Record<string, any>;
  if (!beforeSnapshot || typeof beforeSnapshot !== 'object' || Object.keys(beforeSnapshot).length === 0) {
    throw new Error(`Revision ${revisionId} has an empty beforeSnapshot`);
  }

  const currentData = docSnap.data() || {};
  const nowIso = new Date().toISOString();
  const cleanFields = Array.isArray(fields)
    ? fields.map((f) => String(f).trim()).filter(Boolean)
    : [];

  let revertPayload: Record<string, any>;
  let mode: 'full' | 'partial';
  let revertedKeys: string[];

  if (cleanFields.length > 0) {
    mode = 'partial';
    revertedKeys = cleanFields;
    revertPayload = { updatedAt: FieldValue.serverTimestamp() };
    for (const key of cleanFields) {
      if (Object.prototype.hasOwnProperty.call(beforeSnapshot, key) && beforeSnapshot[key] !== null) {
        revertPayload[key] = beforeSnapshot[key];
      } else {
        revertPayload[key] = FieldValue.delete();
      }
    }
  } else {
    mode = 'full';
    revertedKeys = Array.isArray(revData.changedKeys) ? revData.changedKeys : Object.keys(beforeSnapshot);
    revertPayload = {
      ...beforeSnapshot,
      updatedAt: FieldValue.serverTimestamp(),
    };
  }

  const revertRevisionId = await recordDocumentRevision({
    collection,
    docId,
    beforeData: currentData,
    updatePayload: revertPayload,
    route: '/api/admin/revisions/revert',
    method: 'POST',
    source: 'admin_revert',
    actor,
  });

  if (mode === 'partial') {
    await docRef.update(revertPayload);
  } else {
    await docRef.set(revertPayload);
  }

  await Promise.all([
    revRef.update({
      revertedAt: nowIso,
      revertedBy: actor,
      revertRevisionId: revertRevisionId || null,
    }),
    docRef.collection('activity').add({
      type: 'Update',
      date: nowIso,
      notes: `Document reverted to revision ${revisionId} (${mode}: ${revertedKeys.join(', ')}) by ${actor}.`,
      author: actor,
      syncedWithNetSuite: false,
    }),
  ]);

  return { revertedKeys, mode, revertRevisionId };
}
