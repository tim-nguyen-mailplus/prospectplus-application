import { NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import type { UserProfile } from '@/lib/types';
import {
  buildSalesCommissionRecord,
  isNonCommissionScf,
  isProspectPlusSignup,
  isSarahAuthor,
  isSignedCommissionCompany,
  summarizeCommissionRecords,
  toIsoDateString,
  type RawInvoiceMeta,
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
    const serviceStartMonthsParam = (searchParams.get('serviceStartMonths') || '').trim();
    const selectedServiceStartMonths = serviceStartMonthsParam
      ? serviceStartMonthsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const serviceStartStartDate = (searchParams.get('serviceStartStartDate') || '').trim();
    const serviceStartEndDate = (searchParams.get('serviceStartEndDate') || '').trim();

    const payoutMonthsParam = (searchParams.get('payoutMonths') || '').trim();
    const selectedPayoutMonths = payoutMonthsParam
      ? payoutMonthsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

    const monthsParam = (searchParams.get('months') || '').trim();
    const monthSingleParam = (searchParams.get('month') || '').trim();
    const selectedMonths = monthsParam
      ? monthsParam.split(',').map((s) => s.trim()).filter(Boolean)
      : monthSingleParam && monthSingleParam !== 'all'
        ? [monthSingleParam]
        : [];
    const startDateFilter = (searchParams.get('startDate') || '').trim();
    const endDateFilter = (searchParams.get('endDate') || '').trim();
    const amListParam = (searchParams.get('accountManagers') || '').trim();
    const amSingleParam = (searchParams.get('accountManager') || '').trim();
    const selectedAms = amListParam
      ? amListParam.split(',').map((s) => s.trim()).filter(Boolean)
      : amSingleParam && amSingleParam !== 'all'
        ? [amSingleParam]
        : [];
    const customerFilter = (searchParams.get('customer') || '').trim().toLowerCase();
    const discrepanciesOnly = searchParams.get('discrepanciesOnly') === 'true';
    const eventTypesParam = (searchParams.get('eventTypes') || searchParams.get('eventType') || '').trim();
    const selectedEventTypes = eventTypesParam && eventTypesParam !== 'all'
      ? eventTypesParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];
    const eligibilitiesParam = (searchParams.get('eligibilities') || searchParams.get('eligibility') || '').trim();
    const selectedEligibilities = eligibilitiesParam && eligibilitiesParam !== 'all'
      ? eligibilitiesParam.split(',').map((s) => s.trim()).filter(Boolean)
      : [];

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
        'serviceStartDate',
        'startDate',
        'commDate',
        'dateLocalmileAccepted',
        'localMileAcceptedAt',
        'convertedAt',
        'tncAcceptedAt',
        'termsAccepted',
        'createdAt',
        'dateLeadEntered',
        'quoteSentAt',
        'scfSentAt',
        'dateQuoteSent',
        'signedUpAccountManager',
        'accountManagerAssigned',
        'salesRepAssigned',
        'services',
        'mrr',
        'monthlyValue',
        'isTest',
        'accountType',
        'specialCustomerType',
        'specialBillingRole',
        'linkedSpecialAccountId',
        'linkedSpecialAccountName',
        'bucket',
        'leadBucket',
        'originalBucket',
        'initialAppointmentBucket',
        'isLpoLead',
        'lpoPlusStatus',
        'linkedLPOFranchisees',
        'campaign',
        'campaignName'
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

    // Fetch accepted/signed SCFs and company invoices in parallel via collectionGroup
    const scfByEntityId = new Map<string, ScfAttributionMeta>();
    const invoicesByCompanyId = new Map<string, RawInvoiceMeta[]>();
    const signedIdSet = new Set(signedDocs.map((d) => d.id));

    await Promise.all([
      (async () => {
        try {
          const acceptedStatuses = new Set(['accepted', 'signed', 'quote accepted']);
          const scfSnap = await db
            .collectionGroup('scfs')
            .select(
              'createdByName',
              'createdByEmail',
              'isResell',
              'processCommission',
              'status',
              'mode',
              'type',
              'scfType',
              'isServiceChange',
              'isChangeOfEntity',
              'sentAt',
              'startDate',
              'acceptedAt',
              'signedAt',
              'createdAt'
            )
            .get();

          for (const scfDoc of scfSnap.docs) {
            const parentId = scfDoc.ref.parent.parent?.id;
            if (!parentId || !signedIdSet.has(parentId)) continue;
            const d = scfDoc.data() as ScfAttributionMeta;
            const st = String(d.status || '').trim().toLowerCase();
            if (!acceptedStatuses.has(st) && !d.acceptedAt && !d.signedAt) continue;
            if (isNonCommissionScf(d)) continue;
            const existing = scfByEntityId.get(parentId);
            const newTs = toIsoDateString(d.acceptedAt || d.signedAt || d.createdAt) || '';
            const oldTs = existing ? toIsoDateString(existing.acceptedAt || existing.signedAt || existing.createdAt) || '' : '';
            if (!existing || (d.isResell && !existing.isResell) || (d.isResell === existing.isResell && newTs > oldTs)) {
              scfByEntityId.set(parentId, d);
            }
          }
        } catch (scfErr) {
          console.warn('CollectionGroup scfs query failed in /api/sales-commission:', scfErr);
        }
      })(),
      (async () => {
        try {
          const invSnap = await db
            .collectionGroup('invoices')
            .select(
              'invoiceType',
              'type',
              'invoice_type',
              'status',
              'isPaid',
              'accountingPaid',
              'paidAt',
              'isVoid',
              'voided',
              'subtotalExGst',
              'subtotal',
              'totalAmountExGst',
              'total',
              'invoiceDate',
              'date',
              'createdAt',
              'billingMonth'
            )
            .get();

          for (const invDoc of invSnap.docs) {
            const parentCol = invDoc.ref.parent.parent?.parent?.id;
            const parentId = invDoc.ref.parent.parent?.id;
            if (parentCol !== 'companies' || !parentId || !signedIdSet.has(parentId)) continue;
            const list = invoicesByCompanyId.get(parentId) || [];
            list.push(invDoc.data() as RawInvoiceMeta);
            invoicesByCompanyId.set(parentId, list);
          }
        } catch (invErr) {
          console.warn('CollectionGroup invoices query failed in /api/sales-commission:', invErr);
        }
      })(),
    ]);

    const allRecords: SalesCommissionRecord[] = signedDocs
      .filter((doc) => isProspectPlusSignup(doc.data(), scfByEntityId.get(doc.id)))
      .map((doc) =>
        buildSalesCommissionRecord(
          doc.id,
          doc.data(),
          leadDataById.get(doc.id),
          scfByEntityId.get(doc.id),
          invoicesByCompanyId.get(doc.id)
        )
      )
      .filter((r) => !isSarahAuthor(r.signedUpAccountManager) && !isSarahAuthor(r.resellBy));

    // Sort newest serviceStartDate first, then signedDate, then companyName
    allRecords.sort((a, b) => {
      const sa = a.serviceStartDate || a.signedDate || '';
      const sb = b.serviceStartDate || b.signedDate || '';
      if (sa !== sb) return sb.localeCompare(sa);
      return a.companyName.localeCompare(b.companyName);
    });

    // Build filter option sets from all signed records + active AM/Sales users
    const monthSet = new Set<string>();
    const serviceStartMonthSet = new Set<string>();
    const payoutMonthSet = new Set<string>();
    const amSet = new Set<string>();
    for (const r of allRecords) {
      if (r.signedMonth) monthSet.add(r.signedMonth);
      if (r.serviceStartMonth) serviceStartMonthSet.add(r.serviceStartMonth);
      if (r.invoiceSummary.commissionPayoutMonth) {
        payoutMonthSet.add(r.invoiceSummary.commissionPayoutMonth);
      }
      for (const candidate of [
        r.signedUpAccountManager,
        r.quoteSentBy,
        r.resellBy,
        r.salesRepAssigned,
        r.currentAccountManager,
      ]) {
        if (candidate && candidate !== 'Unassigned' && !isSarahAuthor(candidate)) {
          amSet.add(candidate);
        }
      }
    }

    try {
      const usersSnap = await db
        .collection('users')
        .select('displayName', 'role', 'activeRole', 'assignedRoles', 'disabled')
        .get();
      const amRoleKeywords = ['account manager', 'account managers', 'sales manager', 'am'];
      for (const uDoc of usersSnap.docs) {
        const u = uDoc.data() as any;
        if (u.disabled === true) continue;
        const roles = [
          u.role,
          u.activeRole,
          ...(Array.isArray(u.assignedRoles) ? u.assignedRoles : []),
        ].map(normalizeRole);
        if (roles.some((r) => amRoleKeywords.includes(r))) {
          const name = String(u.displayName || '').trim();
          if (name) amSet.add(name);
        }
      }
    } catch (usersErr) {
      console.warn('Users lookup failed in /api/sales-commission:', usersErr);
    }

    const months = Array.from(monthSet).sort((a, b) => b.localeCompare(a));
    const serviceStartMonths = Array.from(serviceStartMonthSet).sort((a, b) => b.localeCompare(a));
    const payoutMonths = Array.from(payoutMonthSet).sort((a, b) => b.localeCompare(a));
    const accountManagers = Array.from(amSet).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );

    // Apply user filters
    const selectedAmSet = new Set(selectedAms);
    const selectedPayoutMonthSet = new Set(selectedPayoutMonths);
    const hasCustomServiceStart = selectedServiceStartMonths.includes('custom');
    const selectedServiceStartSet = new Set(selectedServiceStartMonths.filter((m) => m !== 'custom'));
    const hasCustomRange = selectedMonths.includes('custom');
    const selectedMonthSet = new Set(selectedMonths.filter((m) => m !== 'custom'));
    const selectedEventTypeSet = new Set(selectedEventTypes);
    const selectedEligibilitySet = new Set(selectedEligibilities);

    const filteredRecords = allRecords.filter((r) => {
      if (selectedServiceStartSet.size > 0 || hasCustomServiceStart) {
        const matchesStartMonth = Boolean(
          r.serviceStartMonth && selectedServiceStartSet.has(r.serviceStartMonth)
        );
        let matchesStartCustom = false;
        if (hasCustomServiceStart) {
          const ymd = r.serviceStartDate ? r.serviceStartDate.slice(0, 10) : '';
          if (ymd) {
            const afterStart = !serviceStartStartDate || ymd >= serviceStartStartDate;
            const beforeEnd = !serviceStartEndDate || ymd <= serviceStartEndDate;
            matchesStartCustom = afterStart && beforeEnd;
          }
        }
        if (!matchesStartMonth && !matchesStartCustom) {
          return false;
        }
      }
      if (selectedMonthSet.size > 0 || hasCustomRange) {
        const matchesMonth = Boolean(r.signedMonth && selectedMonthSet.has(r.signedMonth));
        let matchesCustom = false;
        if (hasCustomRange) {
          const ymd = r.signedDate ? r.signedDate.slice(0, 10) : '';
          if (ymd) {
            const afterStart = !startDateFilter || ymd >= startDateFilter;
            const beforeEnd = !endDateFilter || ymd <= endDateFilter;
            matchesCustom = afterStart && beforeEnd;
          }
        }
        if (!matchesMonth && !matchesCustom) {
          return false;
        }
      }
      if (selectedPayoutMonthSet.size > 0) {
        const pm = r.invoiceSummary.commissionPayoutMonth;
        if (!pm || !selectedPayoutMonthSet.has(pm)) {
          return false;
        }
      }
      if (selectedAmSet.size > 0 && !selectedAmSet.has(r.signedUpAccountManager)) {
        return false;
      }
      if (discrepanciesOnly && !r.hasAmDiscrepancy) {
        return false;
      }
      if (selectedEventTypeSet.size > 0 && !selectedEventTypeSet.has(r.eventType)) {
        return false;
      }
      if (selectedEligibilitySet.size > 0) {
        const timing = r.invoiceSummary.commissionTiming;
        const qual = r.invoiceSummary.commissionQualification;
        const eligKey = r.invoiceSummary.commissionEligible ? 'eligible' : 'ineligible';
        if (
          !selectedEligibilitySet.has(timing) &&
          !selectedEligibilitySet.has(qual) &&
          !selectedEligibilitySet.has(eligKey)
        ) {
          return false;
        }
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
        serviceStartMonths,
        payoutMonths,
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
