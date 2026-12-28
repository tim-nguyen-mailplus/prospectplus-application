import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { invalidateDebtAccountsCache } from '@/lib/debt-management-server';
import { buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';

interface ImportRowInput {
  rowNumber?: number;
  customerId?: string;
  authorEmail?: string;
  authorName?: string;
  customerName?: string;
  internalId?: string;
}

interface RowError {
  rowNumber: number;
  customerId: string;
  authorEmail: string;
  reason: string;
}

interface ResolvedTarget {
  collectionName: 'companies' | 'leads';
  docId: string;
}

interface MatchedUser {
  uid: string;
  name: string;
  email: string;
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

  if (!uid) {
    return { authorized: false, uid: '', name: '' };
  }

  if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) {
    return { authorized: false, uid, name: '' };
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

async function findByCustomerIdentifier(
  db: FirebaseFirestore.Firestore,
  collectionName: 'companies' | 'leads',
  custId: string
): Promise<ResolvedTarget | null> {
  const numericVal = !isNaN(Number(custId)) && custId.trim() !== '' ? Number(custId) : null;
  const fieldCandidates: Array<{ field: string; value: string | number }> = [
    { field: 'internalid', value: custId },
    ...(numericVal !== null ? [{ field: 'internalid', value: numericVal }] : []),
    { field: 'internalId', value: custId },
    ...(numericVal !== null ? [{ field: 'internalId', value: numericVal }] : []),
    { field: 'netsuiteId', value: custId },
    ...(numericVal !== null ? [{ field: 'netsuiteId', value: numericVal }] : []),
    { field: 'customerEntityId', value: custId },
    { field: 'entityId', value: custId },
  ];

  for (const candidate of fieldCandidates) {
    try {
      const snap = await db
        .collection(collectionName)
        .where(candidate.field, '==', candidate.value)
        .limit(1)
        .get();
      if (!snap.empty) {
        return { collectionName, docId: snap.docs[0].id };
      }
    } catch {
      // Continue trying fallback fields
    }
  }

  return null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { rows } = body as {
      rows?: ImportRowInput[];
    };

    const caller = await verifyCaller(req);
    if (!caller.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Unauthorized: Only Admins, Finance, and Debt Management users can import debt management assignments.',
        },
        { status: 403 }
      );
    }

    if (!Array.isArray(rows) || rows.length === 0) {
      return NextResponse.json(
        { success: false, message: 'No rows provided for import.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);

    // 1. Load ProspectPlus users indexed by lowercase email (prefer active users)
    const usersSnap = await db
      .collection('users')
      .select('firstName', 'lastName', 'displayName', 'email', 'disabled')
      .get();

    const usersByEmail = new Map<string, MatchedUser>();
    usersSnap.docs.forEach((doc) => {
      const data = doc.data() || {};
      if (data.disabled === true) return;
      const email = String(data.email || '').trim();
      if (!email) return;
      const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim();
      const name = fullName || String(data.displayName || '').trim() || email;
      usersByEmail.set(email.toLowerCase(), {
        uid: doc.id,
        name,
        email,
      });
    });

    // 2. Collect unique customer IDs to resolve
    const uniqueCustomerIds = Array.from(
      new Set(
        rows
          .map((r) => String(r.customerId || '').trim())
          .filter(Boolean)
      )
    );

    const targetResolveMap = new Map<string, ResolvedTarget>();

    // Step 2a: Direct doc ID check in `companies`
    for (let i = 0; i < uniqueCustomerIds.length; i += 100) {
      const chunk = uniqueCustomerIds.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs);
      snaps.forEach((snap, idx) => {
        if (snap.exists) {
          targetResolveMap.set(chunk[idx], {
            collectionName: 'companies',
            docId: snap.id,
          });
        }
      });
    }

    // Step 2b: Fallback query in `companies` by internalid / internalId / netsuiteId / entityId
    const unresolvedAfterCompanyIds = uniqueCustomerIds.filter(
      (id) => !targetResolveMap.has(id)
    );
    for (let i = 0; i < unresolvedAfterCompanyIds.length; i += 15) {
      const chunk = unresolvedAfterCompanyIds.slice(i, i + 15);
      const matches = await Promise.all(
        chunk.map((custId) => findByCustomerIdentifier(db, 'companies', custId))
      );
      matches.forEach((match, idx) => {
        if (match) {
          targetResolveMap.set(chunk[idx], match);
        }
      });
    }

    // Step 2c: Direct doc ID check in `leads`
    const unresolvedAfterCompanies = uniqueCustomerIds.filter(
      (id) => !targetResolveMap.has(id)
    );
    for (let i = 0; i < unresolvedAfterCompanies.length; i += 100) {
      const chunk = unresolvedAfterCompanies.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('leads').doc(id));
      const snaps = await db.getAll(...refs);
      snaps.forEach((snap, idx) => {
        if (snap.exists) {
          targetResolveMap.set(chunk[idx], {
            collectionName: 'leads',
            docId: snap.id,
          });
        }
      });
    }

    // Step 2d: Fallback query in `leads` by internalid / internalId / netsuiteId / entityId
    const unresolvedAfterLeadIds = uniqueCustomerIds.filter(
      (id) => !targetResolveMap.has(id)
    );
    for (let i = 0; i < unresolvedAfterLeadIds.length; i += 15) {
      const chunk = unresolvedAfterLeadIds.slice(i, i + 15);
      const matches = await Promise.all(
        chunk.map((custId) => findByCustomerIdentifier(db, 'leads', custId))
      );
      matches.forEach((match, idx) => {
        if (match) {
          targetResolveMap.set(chunk[idx], match);
        }
      });
    }

    // 3. Validate rows and deduplicate target updates (last row wins per doc)
    const errors: RowError[] = [];
    const pendingUpdates = new Map<
      string,
      { target: ResolvedTarget; user: MatchedUser }
    >();

    rows.forEach((row, index) => {
      const rowNumber = row.rowNumber ?? index + 2;
      const customerId = String(row.customerId || '').trim();
      const authorEmail = String(row.authorEmail || '').trim();

      if (!customerId) {
        errors.push({
          rowNumber,
          customerId: '',
          authorEmail,
          reason: 'Missing "Debt Coll - Customer ID" value.',
        });
        return;
      }

      if (!authorEmail) {
        errors.push({
          rowNumber,
          customerId,
          authorEmail: '',
          reason: 'Missing "Author Email" value.',
        });
        return;
      }

      const matchedUser = usersByEmail.get(authorEmail.toLowerCase());
      if (!matchedUser) {
        errors.push({
          rowNumber,
          customerId,
          authorEmail,
          reason: `No ProspectPlus user found for email "${authorEmail}".`,
        });
        return;
      }

      const resolvedTarget = targetResolveMap.get(customerId);
      if (!resolvedTarget) {
        errors.push({
          rowNumber,
          customerId,
          authorEmail,
          reason: `No company or lead found for Debt Coll - Customer ID "${customerId}".`,
        });
        return;
      }

      const key = `${resolvedTarget.collectionName}:${resolvedTarget.docId}`;
      pendingUpdates.set(key, { target: resolvedTarget, user: matchedUser });
    });

    // 4. Snapshot existing docs & commit updates in batches (2 writes per target: company/lead doc + debt_metadata)
    const nowIso = new Date().toISOString();
    let updatedCompaniesCount = 0;
    let updatedLeadsCount = 0;
    const operations: GenericRevertOperation[] = [];

    const pendingList = Array.from(pendingUpdates.values());
    const SNAP_CHUNK = 100;
    for (let i = 0; i < pendingList.length; i += SNAP_CHUNK) {
      const slice = pendingList.slice(i, i + SNAP_CHUNK);
      const targetRefs = slice.map(({ target }) => db.collection(target.collectionName).doc(target.docId));
      const metaRefs = slice.map(({ target }) => db.collection('debt_metadata').doc(target.docId));
      const [targetSnaps, metaSnaps] = await Promise.all([
        db.getAll(...targetRefs),
        db.getAll(...metaRefs),
      ]);
      for (let j = 0; j < slice.length; j++) {
        operations.push(
          buildMergeRevertOp(targetRefs[j].path, targetSnaps[j].exists ? targetSnaps[j].data() : null, [
            'debtManagementAssigned',
            'debtAssignedTo',
            'updatedAt',
          ])
        );
        operations.push(
          buildMergeRevertOp(metaRefs[j].path, metaSnaps[j].exists ? metaSnaps[j].data() : null, [
            'companyId',
            'assignedTo',
            'updatedAt',
          ])
        );
      }
    }

    let batch = db.batch();
    let opCount = 0;
    const batches: FirebaseFirestore.WriteBatch[] = [];

    for (const { target, user } of pendingUpdates.values()) {
      const assignedPayload = {
        uid: user.uid,
        name: user.name,
        email: user.email,
        assignedAt: nowIso,
        assignedBy: caller.name,
      };

      const targetRef = db.collection(target.collectionName).doc(target.docId);
      batch.set(
        targetRef,
        {
          debtManagementAssigned: user.name,
          debtAssignedTo: assignedPayload,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      opCount++;

      const metaRef = db.collection('debt_metadata').doc(target.docId);
      batch.set(
        metaRef,
        {
          companyId: target.docId,
          assignedTo: assignedPayload,
          updatedAt: nowIso,
        },
        { merge: true }
      );
      opCount++;

      if (target.collectionName === 'companies') {
        updatedCompaniesCount++;
      } else {
        updatedLeadsCount++;
      }

      if (opCount >= 400) {
        batches.push(batch);
        batch = db.batch();
        opCount = 0;
      }
    }

    if (opCount > 0) {
      batches.push(batch);
    }

    for (const b of batches) {
      await b.commit();
    }

    invalidateDebtAccountsCache();

    const updatedCount = pendingUpdates.size;
    const batchId = await recordImportBatch({
      importType: 'debt_management',
      fileName: String(body?.fileName || '').trim() || 'debt_management_import.csv',
      importedBy: caller.name || 'Admin',
      importedByEmail: (caller as any).email || null,
      importedByUid: (caller as any).uid || 'admin',
      summary: {
        totalRows: rows.length,
        updated: updatedCount,
        updatedCompanies: updatedCompaniesCount,
        updatedLeads: updatedLeadsCount,
        failed: errors.length,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      batchId,
      totalRows: rows.length,
      updatedCount,
      updatedCompaniesCount,
      updatedLeadsCount,
      skippedCount: errors.length,
      errors: errors.slice(0, 200),
      message: `Updated ${updatedCount} account(s) (${updatedCompaniesCount} companies, ${updatedLeadsCount} leads).${errors.length > 0 ? ` ${errors.length} row(s) skipped.` : ''
        }`,
    });
  } catch (error: any) {
    console.error('[debt-management/bulk-import] Error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || 'Failed to import debt management assignments.',
      },
      { status: 500 }
    );
  }
}
