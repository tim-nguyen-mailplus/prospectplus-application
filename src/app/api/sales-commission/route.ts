import { NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import type { UserProfile } from '@/lib/types';
import {
  buildSalesCommissionRecord,
  isSignedCommissionCompany,
  summarizeCommissionRecords,
  toIsoDateString,
  type ScfAttributionMeta,
} from '@/lib/sales-commission-helper';
import type { SalesCommissionRecord, SalesCommissionResponse } from '@/lib/sales-commission-types';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const ALLOWED_ROLE_SET = new Set([
  'admin',
  'superadmin',
  'sales manager',
  'finance manager',
  'finanace manager',
]);

function normalizeRole(role: unknown): string {
  return String(role || '')
    .trim()
    .toLowerCase()
    .replace(/[_-]+/g, ' ');
}

function isAuthorizedForSalesCommission(profile: UserProfile | null): boolean {
  if (!profile) return false;
  if (
    Boolean((profile as any).isSuperAdmin) ||
    Boolean((profile as any).superAdmin)
  ) {
    return true;
  }
  const candidates = [
    profile.activeRole,
    profile.role,
    ...(Array.isArray(profile.assignedRoles) ? profile.assignedRoles : []),
  ];
  return candidates.some((r) => ALLOWED_ROLE_SET.has(normalizeRole(r)));
}

async function authenticateRequest(request: Request): Promise<{
  profile: UserProfile | null;
  errorResponse?: NextResponse;
}> {
  const authHeader = request.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) {
    return {
      profile: null,
      errorResponse: NextResponse.json({ error: 'Authentication required' }, { status: 401 }),
    };
  }

  try {
    const db = getFirestore(adminApp);
    const decoded = await getAuth(adminApp).verifyIdToken(authHeader.substring(7));
    const userDoc = await db.collection('users').doc(decoded.uid).get();
    if (!userDoc.exists) {
      return {
        profile: null,
        errorResponse: NextResponse.json({ error: 'User profile not found' }, { status: 403 }),
      };
    }
    const activeRoleHeader = request.headers.get('X-Active-Role');
    const rawData = userDoc.data() as any;
    const profile: UserProfile = {
      uid: decoded.uid,
      ...rawData,
      ...(activeRoleHeader ? { activeRole: activeRoleHeader } : {}),
    };

    if (!isAuthorizedForSalesCommission(profile)) {
      return {
        profile,
        errorResponse: NextResponse.json(
          { error: 'Access restricted to Admins, Superadmins, Sales Managers, and Finance Managers.' },
          { status: 403 }
        ),
      };
    }

    return { profile };
  } catch (err) {
    console.warn('Token verification failed in /api/sales-commission:', err);
    return {
      profile: null,
      errorResponse: NextResponse.json({ error: 'Invalid or expired session token' }, { status: 401 }),
    };
  }
}

export async function GET(request: Request) {
  const { errorResponse } = await authenticateRequest(request);
  if (errorResponse) return errorResponse;

  try {
    const { searchParams } = new URL(request.url);
    const monthFilter = (searchParams.get('month') || 'all').trim();
    const amFilter = (searchParams.get('accountManager') || 'all').trim();
    const customerFilter = (searchParams.get('customer') || '').trim().toLowerCase();
    const discrepanciesOnly = searchParams.get('discrepanciesOnly') === 'true';

    const db = getFirestore(adminApp);

    const companiesSnap = await db
      .collection('companies')
      .select(
        'companyName',
        'name',
        'entityId',
        'customerEntityId',
        'internalid',
        'franchisee',
        'franchiseeName',
        'state',
        'address',
        'billingAddress',
        'customerStatus',
        'status',
        'customerSource',
        'source',
        'leadSource',
        'signedDate',
        'dateSigned',
        'wonDate',
        'customerSignedDate',
        'dateLocalmileAccepted',
        'localMileAcceptedAt',
        'convertedAt',
        'createdAt',
        'dateLeadEntered',
        'signedUpAccountManager',
        'accountManagerAssigned',
        'salesRepAssigned',
        'services',
        'mrr',
        'monthlyValue',
        'isTest'
      )
      .get();

    const signedDocs = companiesSnap.docs.filter((doc) => {
      const data = doc.data();
      if (data.isTest === true) return false;
      return isSignedCommissionCompany(data);
    });

    // Fetch linked lead docs (same ID) for companies without a locked signedUpAccountManager
    const leadLookupIds = signedDocs
      .filter((d) => !String(d.data().signedUpAccountManager || '').trim())
      .map((d) => d.id);

    const leadDataById = new Map<string, Record<string, any>>();
    const CHUNK_SIZE = 200;
    for (let i = 0; i < leadLookupIds.length; i += CHUNK_SIZE) {
      const chunk = leadLookupIds.slice(i, i + CHUNK_SIZE);
      const refs = chunk.map((id) => db.collection('leads').doc(id));
      const snaps = await db.getAll(...refs);
      for (const snap of snaps) {
        if (snap.exists) {
          leadDataById.set(snap.id, snap.data() || {});
        }
      }
    }

    // Fetch accepted/signed SCFs via collectionGroup to resolve Quote Sent By & Resell By
    const scfByEntityId = new Map<string, ScfAttributionMeta>();
    try {
      const scfSnap = await db
        .collectionGroup('scfs')
        .where('status', 'in', ['Accepted', 'Signed', 'Quote Accepted'])
        .select('createdByName', 'createdByEmail', 'isResell', 'processCommission', 'status', 'acceptedAt', 'signedAt', 'createdAt')
        .get();

      for (const scfDoc of scfSnap.docs) {
        const parentId = scfDoc.ref.parent.parent?.id;
        if (!parentId) continue;
        const d = scfDoc.data() as ScfAttributionMeta;
        const existing = scfByEntityId.get(parentId);
        // Prefer resell SCF or most recently accepted/created SCF
        const newTs = toIsoDateString(d.acceptedAt || d.signedAt || d.createdAt) || '';
        const oldTs = existing ? toIsoDateString(existing.acceptedAt || existing.signedAt || existing.createdAt) || '' : '';
        if (!existing || (d.isResell && !existing.isResell) || (d.isResell === existing.isResell && newTs > oldTs)) {
          scfByEntityId.set(parentId, d);
        }
      }
    } catch (scfErr) {
      console.warn('CollectionGroup scfs query failed in /api/sales-commission:', scfErr);
    }

    const allRecords: SalesCommissionRecord[] = signedDocs.map((doc) =>
      buildSalesCommissionRecord(
        doc.id,
        doc.data(),
        leadDataById.get(doc.id),
        scfByEntityId.get(doc.id)
      )
    );

    // Sort newest signedDate first, then companyName
    allRecords.sort((a, b) => {
      const da = a.signedDate || '';
      const dbStr = b.signedDate || '';
      if (da !== dbStr) return dbStr.localeCompare(da);
      return a.companyName.localeCompare(b.companyName);
    });

    // Build filter option sets from all signed records
    const monthSet = new Set<string>();
    const amSet = new Set<string>();
    for (const r of allRecords) {
      if (r.signedMonth) monthSet.add(r.signedMonth);
      if (r.signedUpAccountManager && r.signedUpAccountManager !== 'Unassigned') {
        amSet.add(r.signedUpAccountManager);
      }
    }

    const months = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
    const accountManagers = Array.from(amSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );

    // Apply user filters
    const filteredRecords = allRecords.filter((r) => {
      if (monthFilter && monthFilter !== 'all' && r.signedMonth !== monthFilter) {
        return false;
      }
      if (amFilter && amFilter !== 'all' && r.signedUpAccountManager !== amFilter) {
        return false;
      }
      if (discrepanciesOnly && !r.hasAmDiscrepancy) {
        return false;
      }
      if (customerFilter) {
        const matchesName = r.companyName.toLowerCase().includes(customerFilter);
        const matchesEntity = r.entityId.toLowerCase().includes(customerFilter);
        const matchesCompanyId = r.companyId.toLowerCase().includes(customerFilter);
        if (!matchesName && !matchesEntity && !matchesCompanyId) {
          return false;
        }
      }
      return true;
    });

    const response: SalesCommissionResponse = {
      records: filteredRecords,
      summary: summarizeCommissionRecords(filteredRecords),
      filterOptions: {
        months,
        accountManagers,
      },
      generatedAt: new Date().toISOString(),
    };

    return NextResponse.json(response);
  } catch (error) {
    console.error('Error in GET /api/sales-commission:', error);
    return NextResponse.json(
      { error: 'Failed to load sales commission signups.' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  const { profile, errorResponse } = await authenticateRequest(request);
  if (errorResponse) return errorResponse;

  try {
    const body = await request.json();
    const companyId = String(body?.companyId || '').trim();
    const signedUpAccountManager = String(body?.signedUpAccountManager || '').trim();

    if (!companyId || !signedUpAccountManager) {
      return NextResponse.json(
        { error: 'companyId and signedUpAccountManager are required.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const compRef = db.collection('companies').doc(companyId);
    const compSnap = await compRef.get();
    if (!compSnap.exists) {
      return NextResponse.json({ error: 'Company record not found.' }, { status: 404 });
    }

    const updatedAt = new Date().toISOString();
    const updatedBy = profile?.displayName || profile?.email || profile?.uid || 'Unknown';

    await compRef.update({
      signedUpAccountManager,
      signedUpAccountManagerUpdatedBy: updatedBy,
      signedUpAccountManagerUpdatedAt: updatedAt,
    });

    return NextResponse.json({
      success: true,
      companyId,
      signedUpAccountManager,
      updatedBy,
      updatedAt,
    });
  } catch (error) {
    console.error('Error in PATCH /api/sales-commission:', error);
    return NextResponse.json(
      { error: 'Failed to update signup account manager.' },
      { status: 500 }
    );
  }
}
