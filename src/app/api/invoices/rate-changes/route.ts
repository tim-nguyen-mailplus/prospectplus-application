import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { canAccessInvoiceRateChanges } from '@/lib/lead-permissions';
import {
  areSameServiceItem,
  deduplicateCompanyServices,
} from '@/lib/invoice-services-catalog';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function parseRate(raw: any): number | null {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = typeof raw === 'number' ? raw : parseFloat(String(raw));
  return Number.isFinite(n) ? Number(n.toFixed(2)) : null;
}

async function authorizeRequestor(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const requestorUid = String(
    searchParams.get('requestorUid') || req.headers.get('x-requestor-uid') || ''
  ).trim();

  if (!requestorUid) {
    return { authorized: false as const, status: 401, error: 'Missing requestorUid' };
  }

  const userSnap = await db.collection('users').doc(requestorUid).get();
  if (!userSnap.exists) {
    return { authorized: false as const, status: 403, error: 'User not found' };
  }

  const userData = { uid: requestorUid, ...userSnap.data() } as any;
  const isSuperAdmin =
    String(userData.role || '').toLowerCase().includes('super') ||
    String(userData.activeRole || '').toLowerCase().includes('super');

  if (!canAccessInvoiceRateChanges(userData, isSuperAdmin, requestorUid)) {
    return {
      authorized: false as const,
      status: 403,
      error: 'Unauthorized: Restricted to Admin, SuperAdmin, Finance, and Finance Manager roles.',
    };
  }

  return { authorized: true as const, userData };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeRequestor(req);
    if (!auth.authorized) {
      return NextResponse.json({ success: false, error: auth.error }, { status: auth.status });
    }

    const { searchParams } = new URL(req.url);
    const billingMonth = String(searchParams.get('billingMonth') || '').trim();
    const franchiseeFilter = String(searchParams.get('franchiseeId') || '').trim();
    const statusFilter = String(searchParams.get('status') || '').trim();
    const scopeFilter = String(searchParams.get('scope') || '').trim();
    const modeFilter = String(searchParams.get('mode') || '').trim();
    const search = String(searchParams.get('search') || '').trim().toLowerCase();

    const [rateSnap, servicesSnap, franchiseesSnap] = await Promise.all([
      db.collection('invoice_rate_changes').orderBy('changedAt', 'desc').limit(500).get(),
      db.collection('services').get(),
      db.collection('franchisees').get(),
    ]);

    const firestoreServices = servicesSnap.docs.map((d) => ({ docId: d.id, ...d.data() }));

    const franchiseeMap = new Map<string, { id: string; name: string; email?: string }>();
    const franchiseesList: Array<{ id: string; name: string; email?: string }> = [];
    for (const fDoc of franchiseesSnap.docs) {
      const fData = fDoc.data() || {};
      const fId = String(fData.internalid || fData.internalId || fData.id || fDoc.id).trim();
      const fName = String(fData.name || fData.franchiseeName || fData.companyName || fId).trim();
      const fEmail = String(fData.email || fData.contactEmail || '').trim() || undefined;
      const entry = { id: fId, name: fName, email: fEmail };
      franchiseeMap.set(fId, entry);
      franchiseeMap.set(fDoc.id, entry);
      if (fName) {
        franchiseeMap.set(fName.toLowerCase(), entry);
        franchiseesList.push(entry);
      }
    }
    franchiseesList.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

    const rawRecords = rateSnap.docs.map((d) => ({ id: d.id, ...d.data() })) as any[];

    // Batch-fetch unique company docs to enrich live company service rates
    const uniqueCompanyIds = Array.from(
      new Set(rawRecords.map((r) => String(r.companyId || '').trim()).filter(Boolean))
    );
    const companyDataMap = new Map<string, any>();
    for (let i = 0; i < uniqueCompanyIds.length; i += 25) {
      const batchIds = uniqueCompanyIds.slice(i, i + 25);
      const refs = batchIds.map((cid) => db.collection('companies').doc(cid));
      const snaps = await db.getAll(...refs);
      for (const s of snaps) {
        if (s.exists) {
          companyDataMap.set(s.id, s.data() || {});
        }
      }
    }

    const enriched = rawRecords.map((rec) => {
      const compId = String(rec.companyId || '').trim();
      const compData = companyDataMap.get(compId) || {};
      const compServices = deduplicateCompanyServices(
        Array.isArray(compData.services) ? compData.services : [],
        firestoreServices
      );

      const matchedService = compServices.find((s) =>
        areSameServiceItem(
          s,
          { itemCode: rec.itemCode, itemName: rec.itemName, service: rec.itemName },
          firestoreServices
        )
      );

      const liveCompanyRate = matchedService
        ? parseRate((matchedService as any).rate ?? (matchedService as any).price ?? 0)
        : null;

      const prevRate = parseRate(rec.previousRate) ?? 0;
      const nextRate = parseRate(rec.newRate) ?? 0;

      const resolvedFranchiseeId = String(
        rec.franchiseeId || compData.franchisee_id || compData.franchiseeId || ''
      ).trim();
      const resolvedFranchiseeName = String(
        rec.franchiseeName || compData.franchisee || compData.franchiseeName || ''
      ).trim();
      const franchiseeEntry =
        franchiseeMap.get(resolvedFranchiseeId) ||
        franchiseeMap.get(resolvedFranchiseeName.toLowerCase());

      return {
        ...rec,
        franchiseeId: resolvedFranchiseeId || franchiseeEntry?.id || null,
        franchiseeName: franchiseeEntry?.name || resolvedFranchiseeName || null,
        franchiseeEmail: franchiseeEntry?.email || null,
        liveCompanyRate,
        companyRateMatchesNew:
          liveCompanyRate !== null && Math.abs(liveCompanyRate - nextRate) <= 0.005,
        companyRateMatchesOld:
          liveCompanyRate !== null && Math.abs(liveCompanyRate - prevRate) <= 0.005,
      };
    });

    const filtered = enriched.filter((rec) => {
      if (billingMonth && billingMonth !== 'all' && rec.billingMonth !== billingMonth) {
        return false;
      }
      if (
        franchiseeFilter &&
        franchiseeFilter !== 'all' &&
        String(rec.franchiseeId || '') !== franchiseeFilter &&
        String(rec.franchiseeName || '').toLowerCase() !== franchiseeFilter.toLowerCase()
      ) {
        return false;
      }
      if (statusFilter && statusFilter !== 'all' && rec.status !== statusFilter) {
        return false;
      }
      if (scopeFilter === 'moving_forward' && !rec.updateRateMovingForward) {
        return false;
      }
      if (scopeFilter === 'one_off' && rec.updateRateMovingForward) {
        return false;
      }
      if (modeFilter && modeFilter !== 'all' && rec.mode !== modeFilter) {
        return false;
      }
      if (search) {
        const hay = [
          rec.companyName,
          rec.invoiceDocumentId,
          rec.invoiceId,
          rec.itemName,
          rec.itemCode,
          rec.franchiseeName,
          rec.changedBy,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    const summary = {
      total: filtered.length,
      pendingReview: filtered.filter((r) => r.status === 'pending_review').length,
      movingForward: filtered.filter((r) => Boolean(r.updateRateMovingForward)).length,
      oneOff: filtered.filter((r) => !r.updateRateMovingForward).length,
      reverted: filtered.filter((r) => r.status === 'reverted_to_old_rate').length,
      verified: filtered.filter((r) => r.status === 'verified_company_updated').length,
      franchiseeQueried: filtered.filter((r) => r.status === 'franchisee_queried').length,
    };

    return NextResponse.json({
      success: true,
      rateChanges: filtered,
      franchisees: franchiseesList,
      summary,
    });
  } catch (err: any) {
    console.error('[API /api/invoices/rate-changes GET] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load invoice rate changes' },
      { status: 500 }
    );
  }
}
