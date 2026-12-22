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
import type {
  SalesCommissionRecord,
  SalesCommissionResponse,
  SalesManagerOption,
} from '@/lib/sales-commission-types';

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
    const smStatusesParam = (searchParams.get('smStatuses') || '').trim();
    const selectedSmStatuses = smStatusesParam && smStatusesParam !== 'all'
      ? smStatusesParam.split(',').map((s) => s.trim()).filter(Boolean)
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
        'signedUpAccountManagerUpdatedBy',
        'signedUpAccountManagerUpdatedAt',
        'commissionAttribution',
        'amConfirmedBy',
        'amConfirmedAt',
        'smReviewRequestedAt',
        'smReviewRequestedBy',
        'smReviewRequestedByUid',
        'smReviewRequestedNote',
        'smReviewTargetName',
        'financeCommissionStatus',
        'financeCommissionUpdatedBy',
        'financeCommissionUpdatedAt',
        'financeCommissionNotes',
        'convertedBy',
        'convertedByEmail',
        'convertedByUid',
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

    // Fetch accepted/signed SCFs, company invoices, signup email deliveries, and users in parallel
    const scfByEntityId = new Map<string, ScfAttributionMeta>();
    const invoicesByCompanyId = new Map<string, RawInvoiceMeta[]>();
    const signupDeliveryByCompanyId = new Map<
      string,
      { email: string; uid: string; sentAt: string }
    >();
    const userByEmail = new Map<string, string>();
    const userByUid = new Map<string, string>();
    const directoryAmNames = new Set<string>();
    const salesManagersList: SalesManagerOption[] = [];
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
      (async () => {
        try {
          const signupSnap = await db
            .collection('campaign_deliveries')
            .where('trackingCategory', '==', 'signup')
            .select('leadId', 'customFrom', 'notifyUserEmail', 'notifyUserId', 'sentAt')
            .get();

          for (const delDoc of signupSnap.docs) {
            const d = delDoc.data() as any;
            const leadId = String(d.leadId || '').trim();
            if (!leadId || !signedIdSet.has(leadId)) continue;
            const email = String(d.customFrom || d.notifyUserEmail || '').trim();
            const uid = String(d.notifyUserId || '').trim();
            if (!email && !uid) continue;
            const sentAt = toIsoDateString(d.sentAt) || '';
            const existing = signupDeliveryByCompanyId.get(leadId);
            if (!existing || sentAt >= existing.sentAt) {
              signupDeliveryByCompanyId.set(leadId, { email, uid, sentAt });
            }
          }
        } catch (delErr) {
          console.warn('Signup deliveries lookup failed in /api/sales-commission:', delErr);
        }
      })(),
      (async () => {
        try {
          const usersSnap = await db
            .collection('users')
            .select('displayName', 'firstName', 'lastName', 'email', 'role', 'activeRole', 'assignedRoles', 'disabled')
            .get();
          const amRoleKeywords = ['account manager', 'account managers', 'sales manager', 'am'];
          for (const uDoc of usersSnap.docs) {
            const u = uDoc.data() as any;
            const fullName =
              String(u.displayName || '').trim() ||
              [u.firstName, u.lastName].filter(Boolean).join(' ').trim();
            const emailLower = String(u.email || '').trim().toLowerCase();
            if (fullName) {
              userByUid.set(uDoc.id, fullName);
              if (emailLower) userByEmail.set(emailLower, fullName);
            }
            if (u.disabled === true) continue;
            const roles = [
              u.role,
              u.activeRole,
              ...(Array.isArray(u.assignedRoles) ? u.assignedRoles : []),
            ].map(normalizeRole);
            if (roles.some((r) => amRoleKeywords.includes(r)) && fullName) {
              directoryAmNames.add(fullName);
            }
            if (roles.includes('sales manager') && fullName) {
              salesManagersList.push({
                uid: uDoc.id,
                name: fullName,
                email: String(u.email || '').trim(),
              });
            }
          }
        } catch (usersErr) {
          console.warn('Users lookup failed in /api/sales-commission:', usersErr);
        }
      })(),
    ]);

    const resolveSenderDisplayName = (
      rawEmailOrName?: unknown,
      rawUid?: unknown,
      fallbackName?: unknown
    ): string => {
      const uidStr = String(rawUid || '').trim();
      if (uidStr && userByUid.has(uidStr)) {
        const name = userByUid.get(uidStr)!;
        if (!isSarahAuthor(name)) return name;
      }
      const raw = String(rawEmailOrName || '').trim();
      if (raw) {
        const bracketMatch = raw.match(/<([^>]+)>/);
        const extractedEmail = (bracketMatch ? bracketMatch[1] : raw).trim().toLowerCase();
        if (extractedEmail.includes('@') && userByEmail.has(extractedEmail)) {
          const name = userByEmail.get(extractedEmail)!;
          if (!isSarahAuthor(name)) return name;
        }
        if (!raw.includes('@') && !isSarahAuthor(raw)) {
          return raw;
        }
      }
      const fb = String(fallbackName || '').trim();
      if (fb && !fb.includes('@') && !isSarahAuthor(fb)) {
        return fb;
      }
      return '';
    };

    const prospectPlusDocs = signedDocs.filter((doc) =>
      isProspectPlusSignup(doc.data(), scfByEntityId.get(doc.id))
    );

    const signupEmailSenderByCompanyId = new Map<string, string>();
    const missingDeliveryIds: string[] = [];

    for (const doc of prospectPlusDocs) {
      const del = signupDeliveryByCompanyId.get(doc.id);
      const resolved = del ? resolveSenderDisplayName(del.email, del.uid) : '';
      if (resolved) {
        signupEmailSenderByCompanyId.set(doc.id, resolved);
      } else {
        missingDeliveryIds.push(doc.id);
      }
    }

    // Check `companies/{id}/emails` for a signup / IT signup notification email before
    // falling back to `convertedBy` (who did the conversion/Won process).
    if (missingDeliveryIds.length > 0) {
      const EMAIL_BATCH = 25;
      for (let i = 0; i < missingDeliveryIds.length; i += EMAIL_BATCH) {
        const batchIds = missingDeliveryIds.slice(i, i + EMAIL_BATCH);
        await Promise.all(
          batchIds.map(async (companyId) => {
            try {
              const emailsSnap = await db
                .collection('companies')
                .doc(companyId)
                .collection('emails')
                .select('sender', 'subject', 'category', 'sentAt')
                .get();

              let bestSender = '';
              let bestPriority = 0;
              let bestSentAt = '';

              for (const emailDoc of emailsSnap.docs) {
                const e = emailDoc.data() as any;
                const category = String(e.category || '').trim().toLowerCase();
                const subject = String(e.subject || '').trim();
                const isSignupEmail =
                  category === 'it_signup_notification' ||
                  /\b(sign\s*up|signup|welcome|onboarding|service\s+agreement)\b/i.test(subject);
                if (!isSignupEmail) continue;

                const senderName = resolveSenderDisplayName(e.sender);
                if (!senderName) continue;

                // Customer-facing signup email (priority 2) > internal IT signup notification (priority 1)
                const priority = category === 'it_signup_notification' ? 1 : 2;
                const sentAt = toIsoDateString(e.sentAt) || '';
                if (
                  priority > bestPriority ||
                  (priority === bestPriority && sentAt >= bestSentAt)
                ) {
                  bestPriority = priority;
                  bestSentAt = sentAt;
                  bestSender = senderName;
                }
              }

              if (bestSender) {
                signupEmailSenderByCompanyId.set(companyId, bestSender);
              }
            } catch {
              // Ignore per-company email lookup errors
            }
          })
        );
      }
    }

    // Fallback to `convertedBy` (who performed the Won/signup conversion process)
    for (const doc of prospectPlusDocs) {
      if (signupEmailSenderByCompanyId.has(doc.id)) continue;
      const data = doc.data();
      const leadData = leadDataById.get(doc.id);
      const convertedSender = resolveSenderDisplayName(
        data.convertedByEmail || leadData?.convertedByEmail,
        data.convertedByUid || leadData?.convertedByUid,
        data.convertedBy || leadData?.convertedBy
      );
      if (convertedSender) {
        signupEmailSenderByCompanyId.set(doc.id, convertedSender);
      }
    }

    const allRecords: SalesCommissionRecord[] = prospectPlusDocs
      .map((doc) =>
        buildSalesCommissionRecord(
          doc.id,
          doc.data(),
          leadDataById.get(doc.id),
          scfByEntityId.get(doc.id),
          invoicesByCompanyId.get(doc.id),
          signupEmailSenderByCompanyId.get(doc.id)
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

    for (const name of directoryAmNames) {
      amSet.add(name);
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
    const selectedSmStatusSet = new Set(selectedSmStatuses);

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
      if (selectedSmStatusSet.size > 0) {
        const matchesConfirmed = selectedSmStatusSet.has('confirmed') && r.smConfirmed;
        const matchesNotConfirmed = selectedSmStatusSet.has('not_confirmed') && !r.smConfirmed;
        const matchesReviewRequested =
          selectedSmStatusSet.has('review_requested') && !r.smConfirmed && Boolean(r.smReviewRequestedAt);
        if (!matchesConfirmed && !matchesNotConfirmed && !matchesReviewRequested) {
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

    const salesManagers = [...salesManagersList].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );

    const response: SalesCommissionResponse = {
      records: filteredRecords,
      summary: summarizeCommissionRecords(filteredRecords),
      filterOptions: {
        months,
        serviceStartMonths,
        payoutMonths,
        accountManagers,
        salesManagers,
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
    const companyIds: string[] = Array.isArray(body?.companyIds)
      ? body.companyIds.map((id: any) => String(id || '').trim()).filter(Boolean)
      : body?.companyId
        ? [String(body.companyId).trim()].filter(Boolean)
        : [];
    const signedUpAccountManager =
      typeof body?.signedUpAccountManager === 'string'
        ? body.signedUpAccountManager.trim()
        : '';
    const financeCommissionStatus = body?.financeCommissionStatus;
    const financeCommissionNotes =
      typeof body?.financeCommissionNotes === 'string'
        ? body.financeCommissionNotes.trim()
        : undefined;
    const smConfirm = body?.smConfirm === true;
    const commissionAttribution = body?.commissionAttribution;

    if (companyIds.length === 0) {
      return NextResponse.json(
        { error: 'companyId or companyIds[] is required.' },
        { status: 400 }
      );
    }

    if (
      financeCommissionStatus !== undefined &&
      !['pending', 'approved', 'on_hold', 'ineligible'].includes(financeCommissionStatus)
    ) {
      return NextResponse.json(
        { error: 'Invalid financeCommissionStatus.' },
        { status: 400 }
      );
    }

    if (
      commissionAttribution !== undefined &&
      commissionAttribution !== 'am_signed' &&
      commissionAttribution !== 'head_office'
    ) {
      return NextResponse.json(
        { error: 'Invalid commissionAttribution.' },
        { status: 400 }
      );
    }

    if (!signedUpAccountManager && financeCommissionStatus === undefined && !smConfirm && commissionAttribution === undefined) {
      return NextResponse.json(
        { error: 'Provide signedUpAccountManager, smConfirm, commissionAttribution, or financeCommissionStatus.' },
        { status: 400 }
      );
    }

    if (smConfirm || commissionAttribution !== undefined) {
      const smAllowed = new Set(['admin', 'superadmin', 'super user', 'sales manager']);
      const isSuper = Boolean((profile as any)?.isSuperAdmin) || Boolean((profile as any)?.superAdmin);
      const roles = [
        profile?.activeRole,
        profile?.role,
        ...(Array.isArray(profile?.assignedRoles) ? profile.assignedRoles : []),
      ];
      const canConfirmSm = isSuper || roles.some((r) => smAllowed.has(normalizeRole(r)));
      if (!canConfirmSm) {
        return NextResponse.json(
          { error: 'Only Sales Managers and Admins can confirm SM commission attribution.' },
          { status: 403 }
        );
      }
    }

    if (financeCommissionStatus !== undefined) {
      const finAllowed = new Set(['admin', 'superadmin', 'super user', 'finance manager', 'finanace manager']);
      const isSuper = Boolean((profile as any)?.isSuperAdmin) || Boolean((profile as any)?.superAdmin);
      const roles = [
        profile?.activeRole,
        profile?.role,
        ...(Array.isArray(profile?.assignedRoles) ? profile.assignedRoles : []),
      ];
      const canConfirmFinance =
        isSuper || roles.some((r) => finAllowed.has(normalizeRole(r)));
      if (!canConfirmFinance) {
        return NextResponse.json(
          { error: 'Only Finance Managers and Admins can confirm or hold commissions.' },
          { status: 403 }
        );
      }
    }

    const db = getFirestore(adminApp);
    const updatedAt = new Date().toISOString();
    const updatedBy =
      profile?.displayName ||
      [profile?.firstName, profile?.lastName].filter(Boolean).join(' ').trim() ||
      profile?.email ||
      profile?.uid ||
      'Unknown';

    const updatePayload: Record<string, any> = {};
    if (signedUpAccountManager) {
      updatePayload.signedUpAccountManager = signedUpAccountManager;
      updatePayload.signedUpAccountManagerUpdatedBy = updatedBy;
      updatePayload.signedUpAccountManagerUpdatedAt = updatedAt;
    }
    if (smConfirm || commissionAttribution !== undefined) {
      updatePayload.commissionAttribution = commissionAttribution || 'am_signed';
      updatePayload.amConfirmedBy = updatedBy;
      updatePayload.amConfirmedAt = updatedAt;
    }
    if (financeCommissionStatus !== undefined) {
      updatePayload.financeCommissionStatus = financeCommissionStatus;
      updatePayload.financeCommissionUpdatedBy = updatedBy;
      updatePayload.financeCommissionUpdatedAt = updatedAt;
      if (financeCommissionNotes !== undefined) {
        updatePayload.financeCommissionNotes = financeCommissionNotes;
      }
    }

    const writes: Promise<any>[] = [];
    const requesterNotifications = new Map<string, string[]>();
    let updatedCount = 0;

    for (const id of companyIds) {
      const compRef = db.collection('companies').doc(id);
      const leadRef = db.collection('leads').doc(id);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);
      if (!compSnap.exists && !leadSnap.exists) continue;
      updatedCount += 1;
      if (compSnap.exists) writes.push(compRef.update(updatePayload));
      if (leadSnap.exists) writes.push(leadRef.update(updatePayload));

      if (smConfirm || commissionAttribution !== undefined) {
        const compData = compSnap.data() || leadSnap.data() || {};
        const reqUid = String(compData.smReviewRequestedByUid || '').trim();
        const compName = String(compData.companyName || compData.name || id).trim();
        if (reqUid && reqUid !== profile?.uid) {
          const list = requesterNotifications.get(reqUid) || [];
          list.push(compName);
          requesterNotifications.set(reqUid, list);
        }
      }
    }

    if (updatedCount === 0) {
      return NextResponse.json({ error: 'Company record not found.' }, { status: 404 });
    }

    await Promise.all(writes);

    if (requesterNotifications.size > 0) {
      const actionLabel =
        commissionAttribution === 'head_office' ? 'marked Head Office' : 'SM confirmed';
      await Promise.all(
        Array.from(requesterNotifications.entries()).map(([reqUid, names]) =>
          db
            .collection('users')
            .doc(reqUid)
            .collection('notifications')
            .add({
              title: `SM Review Completed (${names.length} ${names.length === 1 ? 'account' : 'accounts'})`,
              message: `${updatedBy} ${actionLabel}: ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` +${names.length - 3} more` : ''}.`,
              type: 'sales_commission_sm_confirmed',
              createdAt: updatedAt,
              isRead: false,
              link: '/sales-commission?smStatuses=confirmed',
            })
            .catch((err) => console.warn('Could not notify SM review requester:', err))
        )
      );
    }

    return NextResponse.json({
      success: true,
      count: updatedCount,
      companyId: companyIds[0],
      companyIds,
      ...updatePayload,
      updatedBy,
      updatedAt,
    });
  } catch (error) {
    console.error('Error in PATCH /api/sales-commission:', error);
    return NextResponse.json(
      { error: 'Failed to update sales commission record.' },
      { status: 500 }
    );
  }
}
