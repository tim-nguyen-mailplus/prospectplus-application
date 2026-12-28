import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireUser } from '@/lib/api-auth';
import { canAccessLocationsImport } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);
const LOGS_COLLECTION = 'partner_location_import_logs';
const LOCATIONS_COLLECTION = 'partner_locations';

const IMPORT_FIELDS = [
  'internalId',
  'name',
  'address1',
  'address2',
  'state',
  'suburb',
  'postCode',
  'phone',
  'siteAccessCode',
  'locationType',
  'latitude',
  'longitude',
] as const;

const NUMERIC_FIELDS = new Set<string>(['latitude', 'longitude']);

const REQUIRED_FIELDS = ['internalId', 'name', 'state', 'suburb', 'postCode', 'locationType'] as const;

interface IncomingLocationRow {
  internalId?: string;
  name?: string;
  address1?: string;
  address2?: string;
  state?: string;
  suburb?: string;
  postCode?: string;
  phone?: string;
  siteAccessCode?: string;
  locationType?: string;
  latitude?: string | number | null;
  longitude?: string | number | null;
}

interface FieldDiff {
  field: string;
  oldValue: string;
  newValue: string;
}

interface RevertOperation {
  internalId: string;
  action: 'create' | 'update';
  /** Snapshot of previous values for IMPORT_FIELDS + updatedAt; null means field was absent */
  previousData: Record<string, string | number | null> | null;
  changedFields?: FieldDiff[];
}

function normalizeStr(val: unknown): string {
  if (val === undefined || val === null) return '';
  return String(val).trim();
}

function parseOptionalNumber(val: unknown): { ok: true; value: number | null } | { ok: false } {
  const str = normalizeStr(val);
  if (!str) return { ok: true, value: null };
  const num = Number(str);
  if (!Number.isFinite(num)) return { ok: false };
  return { ok: true, value: num };
}

export async function GET(req: NextRequest) {
  const authResult = await requireUser(req);
  if (authResult.errorResponse || !authResult.user) {
    return authResult.errorResponse!;
  }

  const { user } = authResult;
  const isSuperAdmin =
    SUPER_ADMIN_UIDS.includes(user.uid) ||
    user.role === 'superadmin' ||
    user.activeRole === 'superadmin';
  if (!canAccessLocationsImport(user.userProfile, isSuperAdmin, user.uid)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  try {
    const snap = await db
      .collection(LOGS_COLLECTION)
      .orderBy('createdAt', 'desc')
      .limit(20)
      .get();

    const logs = snap.docs.map((d) => ({
      id: d.id,
      ...d.data(),
    }));

    return NextResponse.json({ success: true, logs });
  } catch (error: any) {
    console.error('[API /admin/partner-locations/import GET] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load import history.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const authResult = await requireUser(req);
  if (authResult.errorResponse || !authResult.user) {
    return authResult.errorResponse!;
  }

  const { user } = authResult;
  const isSuperAdmin =
    SUPER_ADMIN_UIDS.includes(user.uid) ||
    user.role === 'superadmin' ||
    user.activeRole === 'superadmin';
  if (!canAccessLocationsImport(user.userProfile, isSuperAdmin, user.uid)) {
    return NextResponse.json({ success: false, message: 'Forbidden' }, { status: 403 });
  }

  try {
    const body = await req.json().catch(() => null);
    const rows: IncomingLocationRow[] = Array.isArray(body?.rows) ? body.rows : [];
    const fileName = normalizeStr(body?.fileName) || 'partner_locations.csv';
    const dryRun = Boolean(body?.dryRun);

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, message: 'No location rows provided.' },
        { status: 400 }
      );
    }

    const errors: { rowNumber: number; internalId: string; missing: string[] }[] = [];
    const validById = new Map<string, Record<string, string | number | null>>();

    rows.forEach((raw, idx) => {
      const cleaned: Record<string, string | number | null> = {};
      const invalidIssues: string[] = [];

      for (const key of IMPORT_FIELDS) {
        if (NUMERIC_FIELDS.has(key)) {
          const parsed = parseOptionalNumber(raw?.[key]);
          if (!parsed.ok) {
            invalidIssues.push(`${key} (invalid number)`);
            cleaned[key] = null;
          } else {
            cleaned[key] = parsed.value;
          }
        } else {
          cleaned[key] = normalizeStr(raw?.[key]);
        }
      }

      const missing = REQUIRED_FIELDS.filter((reqKey) => !cleaned[reqKey]);
      if (missing.length > 0 || invalidIssues.length > 0) {
        errors.push({
          rowNumber: idx + 2,
          internalId: String(cleaned.internalId || ''),
          missing: [...missing, ...invalidIssues],
        });
        return;
      }

      validById.set(String(cleaned.internalId), cleaned);
    });

    // Fetch existing partner_locations once for accurate diffing
    const existingSnap = await db.collection(LOCATIONS_COLLECTION).get();
    const existingMap = new Map<string, Record<string, any>>();
    existingSnap.forEach((doc) => {
      existingMap.set(doc.id, doc.data() || {});
    });

    const nowIso = new Date().toISOString();
    const operations: RevertOperation[] = [];
    const writes: { internalId: string; data: Record<string, any> }[] = [];

    let createdCount = 0;
    let updatedCount = 0;
    let unchangedCount = 0;

    for (const [internalId, newData] of validById.entries()) {
      const existing = existingMap.get(internalId);

      if (!existing) {
        createdCount++;
        writes.push({
          internalId,
          data: {
            ...newData,
            updatedAt: nowIso,
          },
        });
        operations.push({
          internalId,
          action: 'create',
          previousData: null,
        });
        continue;
      }

      const changedFields: FieldDiff[] = [];
      for (const key of IMPORT_FIELDS) {
        if (NUMERIC_FIELDS.has(key)) {
          const oldParsed = parseOptionalNumber(existing[key]);
          const oldNum = oldParsed.ok ? oldParsed.value : null;
          const newNum = (newData[key] as number | null) ?? null;
          if (oldNum !== newNum) {
            changedFields.push({
              field: key,
              oldValue: oldNum === null ? '' : String(oldNum),
              newValue: newNum === null ? '' : String(newNum),
            });
          }
        } else {
          const oldVal = normalizeStr(existing[key]);
          const newVal = normalizeStr(newData[key]);
          if (oldVal !== newVal) {
            changedFields.push({
              field: key,
              oldValue: oldVal,
              newValue: newVal,
            });
          }
        }
      }

      if (changedFields.length === 0) {
        unchangedCount++;
        continue;
      }

      updatedCount++;
      const previousData: Record<string, string | number | null> = {};
      for (const key of IMPORT_FIELDS) {
        if (existing[key] === undefined) {
          previousData[key] = null;
        } else if (NUMERIC_FIELDS.has(key) && typeof existing[key] === 'number') {
          previousData[key] = existing[key];
        } else {
          previousData[key] = String(existing[key]);
        }
      }
      previousData.updatedAt = existing.updatedAt === undefined ? null : String(existing.updatedAt);

      writes.push({
        internalId,
        data: {
          ...newData,
          updatedAt: nowIso,
        },
      });
      operations.push({
        internalId,
        action: 'update',
        previousData,
        changedFields,
      });
    }

    const summary = {
      totalRows: rows.length,
      validRows: validById.size,
      failed: errors.length,
      created: createdCount,
      updated: updatedCount,
      unchanged: unchangedCount,
    };

    const sampleChanges = operations
      .filter((op) => op.action === 'update')
      .slice(0, 25)
      .map((op) => ({
        internalId: op.internalId,
        changedFields: op.changedFields || [],
      }));

    if (dryRun) {
      return NextResponse.json({
        success: true,
        preview: true,
        summary,
        sampleChanges,
        sampleErrors: errors.slice(0, 25),
      });
    }

    // Apply only created and changed records in Firestore batches of 400
    const WRITE_CHUNK = 400;
    for (let i = 0; i < writes.length; i += WRITE_CHUNK) {
      const chunk = writes.slice(i, i + WRITE_CHUNK);
      const batch = db.batch();
      for (const item of chunk) {
        const ref = db.collection(LOCATIONS_COLLECTION).doc(item.internalId);
        batch.set(ref, item.data, { merge: true });
      }
      await batch.commit();
    }

    let batchId: string | null = null;
    if (operations.length > 0) {
      const logRef = db.collection(LOGS_COLLECTION).doc();
      batchId = logRef.id;

      const OP_CHUNK_SIZE = 200;
      const chunkCount = Math.ceil(operations.length / OP_CHUNK_SIZE);

      await logRef.set({
        fileName,
        status: 'applied',
        createdAt: nowIso,
        importedBy: user.userProfile?.displayName || user.email || user.uid,
        importedByEmail: user.email || null,
        importedByUid: user.uid,
        summary,
        chunkCount,
        operationCount: operations.length,
        serverTimestamp: FieldValue.serverTimestamp(),
      });

      for (let i = 0; i < operations.length; i += OP_CHUNK_SIZE) {
        const chunkIdx = Math.floor(i / OP_CHUNK_SIZE);
        const chunkOps = operations.slice(i, i + OP_CHUNK_SIZE);
        await logRef.collection('chunks').doc(String(chunkIdx)).set({
          index: chunkIdx,
          operations: chunkOps,
        });
      }
    }

    return NextResponse.json({
      success: true,
      preview: false,
      batchId,
      summary,
      sampleChanges,
      sampleErrors: errors.slice(0, 25),
    });
  } catch (error: any) {
    console.error('[API /admin/partner-locations/import POST] error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Import failed.' },
      { status: 500 }
    );
  }
}
