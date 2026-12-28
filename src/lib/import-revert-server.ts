import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireUser, type AuthUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  VALID_IMPORT_TYPES,
  type GenericRevertOperation,
  type ImportBatchSummary,
  type ImportLogEntry,
  type ImportType,
} from '@/lib/import-revert-types';

const db = getFirestore(adminApp);
const HISTORIES_COLLECTION = 'import_histories';

const FINANCE_IMPORT_TYPES = new Set<ImportType>([
  'products',
  'services',
  'company_fee_rules',
  'invoice_templates',
  'invoices',
  'bills',
  'payments',
  'credit_memos',
  'bill_credits',
  'journals',
]);

const MARKETING_IMPORT_TYPES = new Set<ImportType>(['marketing_leads', 'surveys']);

const FINANCE_ROLES = new Set([
  'admin',
  'super_admin',
  'super admin',
  'super user',
  'superadmin',
  'finance manager',
  'finanace manager',
]);

const MARKETING_ROLES = new Set([
  'admin',
  'super_admin',
  'super admin',
  'super user',
  'superadmin',
  'marketing',
  'marketing specialist',
  'marketing manager',
  'head of marketing',
]);

function isPlainObject(val: unknown): val is Record<string, any> {
  if (!val || typeof val !== 'object') return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively strips `undefined` values so Firestore Admin SDK never throws
 * when persisting arbitrary before-snapshots into chunk documents.
 */
export function sanitizeForFirestore(val: any): any {
  if (val === undefined) return null;
  if (val === null || typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.map((item) => (item === undefined ? null : sanitizeForFirestore(item)));
  }
  if (!isPlainObject(val)) {
    // Preserve Firestore Timestamp, Date, GeoPoint, etc.
    return val;
  }
  const out: Record<string, any> = {};
  for (const [k, v] of Object.entries(val)) {
    if (v !== undefined) {
      out[k] = sanitizeForFirestore(v);
    }
  }
  return out;
}

/**
 * Helper to build a partial-update revert operation for a document where
 * `newFields` were merged onto `existingData`.
 */
export function buildMergeRevertOp(
  docPath: string,
  existingData: Record<string, any> | null | undefined,
  writtenKeys: string[]
): GenericRevertOperation {
  if (!existingData) {
    return {
      docPath,
      action: 'create',
      previousData: null,
    };
  }

  const previousData: Record<string, any> = {};
  const deleteFields: string[] = [];

  for (const key of writtenKeys) {
    if (existingData[key] === undefined) {
      deleteFields.push(key);
    } else {
      previousData[key] = sanitizeForFirestore(existingData[key]);
    }
  }

  return {
    docPath,
    action: 'update',
    previousData,
    ...(deleteFields.length > 0 ? { deleteFields } : {}),
  };
}

/**
 * Helper to build a full-document revert operation (restores entire doc via `set`).
 */
export function buildFullDocRevertOp(
  docPath: string,
  existingData: Record<string, any> | null | undefined
): GenericRevertOperation {
  if (!existingData) {
    return {
      docPath,
      action: 'create',
      previousData: null,
    };
  }
  return {
    docPath,
    action: 'update',
    replaceDoc: true,
    previousData: sanitizeForFirestore(existingData),
  };
}

export function isValidImportType(val: unknown): val is ImportType {
  return typeof val === 'string' && VALID_IMPORT_TYPES.has(val as ImportType);
}

export async function authorizeImportAccess(
  req: Request,
  importType: ImportType
): Promise<{ user: AuthUser; errorResponse?: undefined } | { user?: undefined; errorResponse: NextResponse }> {
  const authResult = await requireUser(req, {
    disallowedRoles: ['user', 'franchisee', 'lead'],
  });
  if (authResult.errorResponse || !authResult.user) {
    return authResult as { user?: undefined; errorResponse: NextResponse };
  }

  const { user } = authResult;
  const isSuperAdmin =
    SUPER_ADMIN_UIDS.includes(user.uid) ||
    user.role === 'superadmin' ||
    user.activeRole === 'superadmin';

  if (isSuperAdmin) {
    return { user };
  }

  const roleValues = [
    user.role,
    user.activeRole,
    ...(Array.isArray(user.userProfile?.assignedRoles) ? user.userProfile!.assignedRoles : []),
  ]
    .filter(Boolean)
    .map((r) => String(r).trim().toLowerCase());

  if (FINANCE_IMPORT_TYPES.has(importType)) {
    const hasFinanceRole = roleValues.some((r) => FINANCE_ROLES.has(r));
    if (!hasFinanceRole || EXCLUDED_ACCOUNTING_UIDS.includes(user.uid)) {
      return {
        errorResponse: NextResponse.json(
          { success: false, message: 'Forbidden: Finance or Admin permissions required.' },
          { status: 403 }
        ),
      };
    }
    return { user };
  }

  if (MARKETING_IMPORT_TYPES.has(importType)) {
    const hasMarketingRole = roleValues.some((r) => MARKETING_ROLES.has(r));
    if (!hasMarketingRole) {
      return {
        errorResponse: NextResponse.json(
          { success: false, message: 'Forbidden: Marketing or Admin permissions required.' },
          { status: 403 }
        ),
      };
    }
    return { user };
  }

  // Remaining admin/CRM imports (debt_management, lpo_leads, operators)
  return { user };
}

export async function recordImportBatch(params: {
  importType: ImportType;
  fileName: string;
  importedBy: string;
  importedByEmail?: string | null;
  importedByUid: string;
  summary: ImportBatchSummary;
  operations: GenericRevertOperation[];
}): Promise<string | null> {
  const { importType, fileName, importedBy, importedByEmail, importedByUid, summary, operations } = params;
  if (!operations || operations.length === 0) return null;

  const nowIso = new Date().toISOString();
  const batchesRef = db.collection(HISTORIES_COLLECTION).doc(importType).collection('batches');
  const logRef = batchesRef.doc();
  const batchId = logRef.id;

  const OP_CHUNK_SIZE = 200;
  const chunkCount = Math.ceil(operations.length / OP_CHUNK_SIZE);

  await logRef.set({
    importType,
    fileName: fileName || `${importType}_import.csv`,
    status: 'applied',
    createdAt: nowIso,
    importedBy: importedBy || 'Admin',
    importedByEmail: importedByEmail || null,
    importedByUid,
    summary: sanitizeForFirestore(summary || {}),
    chunkCount,
    operationCount: operations.length,
    serverTimestamp: FieldValue.serverTimestamp(),
  });

  for (let i = 0; i < operations.length; i += OP_CHUNK_SIZE) {
    const chunkIdx = Math.floor(i / OP_CHUNK_SIZE);
    const chunkOps = operations.slice(i, i + OP_CHUNK_SIZE).map((op) => sanitizeForFirestore(op));
    await logRef.collection('chunks').doc(String(chunkIdx)).set({
      index: chunkIdx,
      operations: chunkOps,
    });
  }

  return batchId;
}

export async function getImportHistory(importType: ImportType, limitCount = 20): Promise<ImportLogEntry[]> {
  const snap = await db
    .collection(HISTORIES_COLLECTION)
    .doc(importType)
    .collection('batches')
    .orderBy('createdAt', 'desc')
    .limit(limitCount)
    .get();

  return snap.docs.map((d) => ({
    id: d.id,
    ...(d.data() as Omit<ImportLogEntry, 'id'>),
  }));
}

export async function revertImportBatch(params: {
  importType: ImportType;
  batchId: string;
  revertedBy: string;
  revertedByEmail?: string | null;
  revertedByUid: string;
}): Promise<{
  batchId: string;
  revertedCount: number;
  deletedCreatedCount: number;
  restoredUpdatedCount: number;
}> {
  const { importType, batchId, revertedBy, revertedByEmail, revertedByUid } = params;
  const logRef = db
    .collection(HISTORIES_COLLECTION)
    .doc(importType)
    .collection('batches')
    .doc(batchId);

  const logSnap = await logRef.get();
  if (!logSnap.exists) {
    throw new Error('NOT_FOUND:Import batch not found.');
  }

  const logData = logSnap.data() || {};
  if (logData.status === 'reverted') {
    throw new Error('ALREADY_REVERTED:This import batch has already been reverted.');
  }

  const chunksSnap = await logRef.collection('chunks').orderBy('index', 'asc').get();
  const operations: GenericRevertOperation[] = [];
  chunksSnap.forEach((doc) => {
    const data = doc.data();
    if (Array.isArray(data?.operations)) {
      operations.push(...data.operations);
    }
  });

  // Deduplicate by docPath in case multiple ops in one batch touched the same doc;
  // keep the earliest operation (which holds the true pre-import state).
  const firstOpByPath = new Map<string, GenericRevertOperation>();
  for (const op of operations) {
    if (!op?.docPath) continue;
    if (!firstOpByPath.has(op.docPath)) {
      firstOpByPath.set(op.docPath, op);
    }
  }
  const uniqueOps = Array.from(firstOpByPath.values());

  let deletedCreatedCount = 0;
  let restoredUpdatedCount = 0;

  const WRITE_CHUNK = 400;
  for (let i = 0; i < uniqueOps.length; i += WRITE_CHUNK) {
    const chunk = uniqueOps.slice(i, i + WRITE_CHUNK);
    const batch = db.batch();

    for (const op of chunk) {
      const ref = db.doc(op.docPath);
      if (op.action === 'create') {
        batch.delete(ref);
        deletedCreatedCount++;
      } else if (op.action === 'update') {
        if (op.replaceDoc && op.previousData) {
          batch.set(ref, op.previousData);
          restoredUpdatedCount++;
        } else {
          const restorePayload: Record<string, any> = {
            ...(op.previousData || {}),
          };
          if (Array.isArray(op.deleteFields)) {
            for (const field of op.deleteFields) {
              restorePayload[field] = FieldValue.delete();
            }
          }
          if (Object.keys(restorePayload).length > 0) {
            batch.set(ref, restorePayload, { merge: true });
            restoredUpdatedCount++;
          }
        }
      }
    }

    await batch.commit();
  }

  const nowIso = new Date().toISOString();
  await logRef.update({
    status: 'reverted',
    revertedAt: nowIso,
    revertedBy: revertedBy || 'Admin',
    revertedByEmail: revertedByEmail || null,
    revertedByUid,
  });

  return {
    batchId,
    revertedCount: deletedCreatedCount + restoredUpdatedCount,
    deletedCreatedCount,
    restoredUpdatedCount,
  };
}
