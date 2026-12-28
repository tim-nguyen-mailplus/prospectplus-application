import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { recordCustomerFuelSurchargeChange } from '@/lib/fuel-surcharge-history-server';
import { buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';

export const dynamic = 'force-dynamic';

interface ImportRowInput {
  rowNumber?: number;
  companyId?: string;
  accountAdminFeeNotApplicable?: string;
  fsSurchargeRate?: string;
  serviceFuelSurcharge?: string;
  fixedFuelSurcharge?: string;
}

interface RowError {
  rowNumber: number;
  companyId: string;
  reason: string;
}

const ALLOWED_ROLES = [
  'admin',
  'super_admin',
  'super admin',
  'super user',
  'superadmin',
  'finance manager',
  'finanace manager',
  'finance',
  'debt management',
  'debt_management',
  'debt-management',
];

async function verifyCaller(
  req: NextRequest
): Promise<{ authorized: boolean; uid: string; name: string }> {
  const db = getFirestore(adminApp);
  let uid = '';

  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || '';
  if (authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) {
      try {
        const decoded = await getAuth(adminApp).verifyIdToken(token);
        uid = decoded.uid || '';
      } catch {
        return { authorized: false, uid: '', name: '' };
      }
    }
  }

  if (!uid || EXCLUDED_ACCOUNTING_UIDS.includes(uid)) {
    return { authorized: false, uid: '', name: '' };
  }

  const userDoc = await db.collection('users').doc(uid).get();
  const uData = userDoc.exists ? userDoc.data() || {} : {};
  const name =
    `${uData.firstName || ''} ${uData.lastName || ''}`.trim() ||
    String(uData.displayName || '').trim() ||
    String(uData.email || '').trim() ||
    'Data Management Import';

  if (SUPER_ADMIN_UIDS.includes(uid) || uData.isSuperAdmin === true || uData.superAdmin === true) {
    return { authorized: true, uid, name };
  }

  if (!userDoc.exists) {
    return { authorized: false, uid, name: '' };
  }

  const role = String(uData.activeRole || uData.defaultRole || uData.role || '')
    .trim()
    .toLowerCase();
  const assignedRoles = Array.isArray(uData.assignedRoles)
    ? uData.assignedRoles.map((r: unknown) => String(r).trim().toLowerCase())
    : [];

  const authorized =
    ALLOWED_ROLES.includes(role) ||
    assignedRoles.some((r: string) => ALLOWED_ROLES.includes(r));

  return { authorized, uid, name };
}

function parseAdminFeeNotApplicable(raw?: string): {
  provided: boolean;
  value?: 'Yes' | 'No';
  error?: string;
} {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { provided: false };

  const lower = trimmed.toLowerCase();
  if (['yes', 'y', 'true', '1', 'waived', 'not applicable'].includes(lower)) {
    return { provided: true, value: 'Yes' };
  }
  if (['no', 'n', 'false', '0', 'applicable'].includes(lower)) {
    return { provided: true, value: 'No' };
  }
  return {
    provided: true,
    error: `Invalid Account Admin Fee Not Applicable value "${trimmed}". Expected Yes or No.`,
  };
}

function parseFuelSurchargeInputs(
  rawRate?: string,
  rawStatus?: string,
  rawFixed?: string
): {
  provided: boolean;
  serviceFuelSurcharge?: 'Yes' | 'No';
  serviceFuelSurchargeValue?: number | null;
  fixedFuelSurcharge?: boolean;
  error?: string;
} {
  const rateStr = String(rawRate ?? '').trim();
  const statusStr = String(rawStatus ?? '').trim();
  const fixedStr = String(rawFixed ?? '').trim();

  if (!rateStr && !statusStr && !fixedStr) {
    return { provided: false };
  }

  let derivedStatus: 'Yes' | 'No' | undefined;
  let derivedValue: number | null | undefined;
  let derivedFixed: boolean | undefined;

  if (fixedStr) {
    const fixedLower = fixedStr.toLowerCase();
    if (['yes', 'y', 'true', '1', 'fixed'].includes(fixedLower)) {
      derivedFixed = true;
    } else if (['no', 'n', 'false', '0', 'monthly', 'default'].includes(fixedLower)) {
      derivedFixed = false;
    } else {
      return {
        provided: true,
        error: `Invalid Fixed Fuel Surcharge value "${fixedStr}". Expected Yes or No.`,
      };
    }
  }

  if (statusStr) {
    const statusLower = statusStr.toLowerCase();
    if (['yes', 'y', 'true', '1'].includes(statusLower)) {
      derivedStatus = 'Yes';
    } else if (['no', 'n', 'false', '0', 'exempt'].includes(statusLower)) {
      derivedStatus = 'No';
      derivedValue = 0;
      derivedFixed = false;
    } else {
      return {
        provided: true,
        error: `Invalid Service Fuel Surcharge value "${statusStr}". Expected Yes or No.`,
      };
    }
  }

  if (rateStr) {
    const rateLower = rateStr.toLowerCase();
    if (['exempt', 'no', 'n/a', 'waived'].includes(rateLower)) {
      derivedStatus = 'No';
      derivedValue = 0;
      derivedFixed = false;
    } else if (['default', 'standard', 'mailplus', 'clear'].includes(rateLower)) {
      derivedStatus = derivedStatus ?? 'Yes';
      derivedValue = null;
      derivedFixed = false;
    } else {
      const cleaned = rateStr.replace(/%/g, '').trim();
      const num = Number(cleaned);
      if (!Number.isFinite(num) || num < 0 || num > 100) {
        return {
          provided: true,
          error: `Invalid FS Surcharge Rate "${rateStr}". Expected a percentage (0–100), "Exempt", or "Default".`,
        };
      }
      if (num === 0) {
        derivedStatus = 'No';
        derivedValue = 0;
        derivedFixed = false;
      } else {
        derivedStatus = derivedStatus === 'No' ? 'No' : 'Yes';
        derivedValue = Number(num.toFixed(2));
        derivedFixed = derivedFixed !== undefined ? derivedFixed : derivedStatus === 'Yes';
      }
    }
  } else if (derivedFixed === false && derivedStatus !== 'No') {
    derivedStatus = derivedStatus ?? 'Yes';
    derivedValue = null;
  } else if (derivedFixed === true && derivedStatus !== 'No') {
    derivedStatus = derivedStatus ?? 'Yes';
  }

  return {
    provided: true,
    ...(derivedStatus !== undefined ? { serviceFuelSurcharge: derivedStatus } : {}),
    ...(derivedValue !== undefined ? { serviceFuelSurchargeValue: derivedValue } : {}),
    ...(derivedFixed !== undefined ? { fixedFuelSurcharge: derivedFixed } : {}),
  };
}

interface ParsedValidRow {
  rowNumber: number;
  companyId: string;
  updates: Record<string, any>;
  hasFuelUpdate: boolean;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const rows: ImportRowInput[] = Array.isArray(body?.rows) ? body.rows : [];

    const caller = await verifyCaller(req);
    if (!caller.authorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized. Admin or Finance role required.' },
        { status: 403 }
      );
    }

    if (rows.length === 0) {
      return NextResponse.json(
        { success: false, message: 'No rows provided for import.' },
        { status: 400 }
      );
    }

    const errors: RowError[] = [];
    const validRowsByCompany = new Map<string, ParsedValidRow>();

    for (let i = 0; i < rows.length; i++) {
      const raw = rows[i];
      const rowNumber = typeof raw.rowNumber === 'number' ? raw.rowNumber : i + 2;
      const companyId = String(raw.companyId ?? '').trim();

      if (!companyId || companyId.includes('/')) {
        errors.push({
          rowNumber,
          companyId: companyId || '',
          reason: companyId ? 'Invalid Company Doc ID (cannot contain "/").' : 'Missing Company Doc ID.',
        });
        continue;
      }

      const adminFeeParsed = parseAdminFeeNotApplicable(raw.accountAdminFeeNotApplicable);
      if (adminFeeParsed.error) {
        errors.push({ rowNumber, companyId, reason: adminFeeParsed.error });
        continue;
      }

      const fuelParsed = parseFuelSurchargeInputs(
        raw.fsSurchargeRate,
        raw.serviceFuelSurcharge,
        raw.fixedFuelSurcharge
      );
      if (fuelParsed.error) {
        errors.push({ rowNumber, companyId, reason: fuelParsed.error });
        continue;
      }

      if (!adminFeeParsed.provided && !fuelParsed.provided) {
        errors.push({
          rowNumber,
          companyId,
          reason: 'No Account Admin Fee Not Applicable or FS Surcharge Rate value provided.',
        });
        continue;
      }

      const updates: Record<string, any> = {};
      if (adminFeeParsed.provided && adminFeeParsed.value !== undefined) {
        updates.accountAdminFeeNotApplicable = adminFeeParsed.value;
      }
      if (fuelParsed.provided) {
        if (fuelParsed.serviceFuelSurcharge !== undefined) {
          updates.serviceFuelSurcharge = fuelParsed.serviceFuelSurcharge;
        }
        if (fuelParsed.serviceFuelSurchargeValue !== undefined) {
          updates.serviceFuelSurchargeValue = fuelParsed.serviceFuelSurchargeValue;
        }
        if (fuelParsed.fixedFuelSurcharge !== undefined) {
          updates.fixedFuelSurcharge = fuelParsed.fixedFuelSurcharge;
        }
      }

      // If duplicate companyId appears later in the CSV, last row wins
      validRowsByCompany.set(companyId, {
        rowNumber,
        companyId,
        updates,
        hasFuelUpdate: fuelParsed.provided,
      });
    }

    const db = getFirestore(adminApp);
    const validEntries = Array.from(validRowsByCompany.values());

    let updatedCompaniesCount = 0;
    let updatedLeadsCount = 0;
    const fuelHistoryTasks: Array<{
      companyId: string;
      serviceFuelSurcharge?: string;
      serviceFuelSurchargeValue?: number | null;
      fixedFuelSurcharge?: boolean;
    }> = [];
    const operations: GenericRevertOperation[] = [];

    const nowIso = new Date().toISOString();
    const LOOKUP_CHUNK = 100;

    for (let i = 0; i < validEntries.length; i += LOOKUP_CHUNK) {
      const chunk = validEntries.slice(i, i + LOOKUP_CHUNK);
      const companyRefs = chunk.map((entry) => db.collection('companies').doc(entry.companyId));
      const leadRefs = chunk.map((entry) => db.collection('leads').doc(entry.companyId));

      const [companySnaps, leadSnaps] = await Promise.all([
        db.getAll(...companyRefs),
        db.getAll(...leadRefs),
      ]);

      const batch = db.batch();
      let batchOps = 0;

      for (let j = 0; j < chunk.length; j++) {
        const entry = chunk[j];
        const compSnap = companySnaps[j];
        const leadSnap = leadSnaps[j];

        if (!compSnap.exists) {
          errors.push({
            rowNumber: entry.rowNumber,
            companyId: entry.companyId,
            reason: `Company document "${entry.companyId}" not found in companies collection.`,
          });
          continue;
        }

        const compData = compSnap.data() || {};
        if (
          entry.updates.fixedFuelSurcharge === true &&
          entry.updates.serviceFuelSurchargeValue === undefined
        ) {
          const existingVal = Number(
            String(compData.serviceFuelSurchargeValue ?? '').replace('%', '').trim()
          );
          if (
            compData.serviceFuelSurchargeValue === undefined ||
            compData.serviceFuelSurchargeValue === null ||
            String(compData.serviceFuelSurchargeValue).trim() === '' ||
            isNaN(existingVal) ||
            existingVal <= 0
          ) {
            errors.push({
              rowNumber: entry.rowNumber,
              companyId: entry.companyId,
              reason:
                'Fixed Fuel Surcharge is Yes, but no FS Surcharge Rate was provided and company has no existing rate.',
            });
            continue;
          }
        }
        const payload = {
          ...entry.updates,
          updatedAt: nowIso,
        };

        batch.update(companyRefs[j], payload);
        operations.push(buildMergeRevertOp(companyRefs[j].path, compData, Object.keys(payload)));
        batchOps++;
        updatedCompaniesCount++;

        if (leadSnap.exists) {
          batch.update(leadRefs[j], payload);
          operations.push(buildMergeRevertOp(leadRefs[j].path, leadSnap.data() || {}, Object.keys(payload)));
          batchOps++;
          updatedLeadsCount++;
        }

        if (entry.hasFuelUpdate) {
          fuelHistoryTasks.push({
            companyId: entry.companyId,
            serviceFuelSurcharge:
              entry.updates.serviceFuelSurcharge !== undefined
                ? entry.updates.serviceFuelSurcharge
                : compData.serviceFuelSurcharge,
            serviceFuelSurchargeValue:
              entry.updates.serviceFuelSurchargeValue !== undefined
                ? entry.updates.serviceFuelSurchargeValue
                : compData.serviceFuelSurchargeValue,
            fixedFuelSurcharge:
              entry.updates.fixedFuelSurcharge !== undefined
                ? entry.updates.fixedFuelSurcharge
                : compData.fixedFuelSurcharge,
          });
        }
      }

      if (batchOps > 0) {
        await batch.commit();
      }
    }

    // Record fuel surcharge history entries in small parallel batches
    const HISTORY_CONCURRENCY = 10;
    for (let i = 0; i < fuelHistoryTasks.length; i += HISTORY_CONCURRENCY) {
      const slice = fuelHistoryTasks.slice(i, i + HISTORY_CONCURRENCY);
      await Promise.all(
        slice.map((task) =>
          recordCustomerFuelSurchargeChange({
            companyId: task.companyId,
            serviceFuelSurcharge: task.serviceFuelSurcharge,
            serviceFuelSurchargeValue: task.serviceFuelSurchargeValue,
            fixedFuelSurcharge: typeof task.fixedFuelSurcharge === 'boolean' ? task.fixedFuelSurcharge : undefined,
            source: 'profile_edit',
            reason: 'Bulk updated via Admin Data Management CSV Import',
            updatedBy: caller.name,
          }).catch((err) => {
            console.warn(`[bulk-import-fee-rules] Failed to record fuel history for ${task.companyId}:`, err);
          })
        )
      );
    }

    const skippedCount = errors.length;
    const batchId = await recordImportBatch({
      importType: 'company_fee_rules',
      fileName: String(body?.fileName || '').trim() || 'company_fee_rules_import.csv',
      importedBy: caller.name || 'Admin',
      importedByEmail: (caller as any).email || null,
      importedByUid: (caller as any).uid || 'admin',
      summary: {
        totalRows: rows.length,
        updated: updatedCompaniesCount,
        updatedLeads: updatedLeadsCount,
        failed: skippedCount,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      batchId,
      totalRows: rows.length,
      updatedCompaniesCount,
      updatedLeadsCount,
      skippedCount,
      errors,
      message: `Updated ${updatedCompaniesCount} compan${updatedCompaniesCount === 1 ? 'y' : 'ies'}${
        updatedLeadsCount > 0 ? ` (and ${updatedLeadsCount} linked lead${updatedLeadsCount === 1 ? '' : 's'})` : ''
      }${skippedCount > 0 ? `, skipped ${skippedCount} row${skippedCount === 1 ? '' : 's'}` : ''}.`,
    });
  } catch (err: any) {
    console.error('[API bulk-import-fee-rules] Error:', err);
    return NextResponse.json(
      { success: false, message: err?.message || 'Failed to import company fee & surcharge rules.' },
      { status: 500 }
    );
  }
}
