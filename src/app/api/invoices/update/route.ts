import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  updateCustomerInvoiceInNetSuite,
  UpdateCustomerInvoicePayload,
} from '@/services/netsuite-invoice-proxy';
import { isFortnightlyFrequency, normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import { ALLOWED_CUSTOMER_INVOICING_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  canCreateCustomerInvoice,
  areSameServiceItem,
  deduplicateCompanyServices,
  resolveCanonicalServiceIdentity,
  resolveServiceCatalogItem,
  calculateFuelSurchargeBaseSubtotal,
  calculateFuelSurchargeAmount,
} from '@/lib/invoice-services-catalog';
import { calculateMonthlyValue } from '@/lib/mrr';
import {
  canAccessCustomerInvoicing,
  canEditLockedHeadOfficeInvoice,
  isFranchiseeRole,
  isLostCustomerOrLead,
} from '@/lib/lead-permissions';
import { isCompanyOwnedFranchisee } from '@/lib/accounting-types';
import { isDashbackCustomer, isNpPrefixedCustomer } from '@/lib/special-customer-utils';
import { syncFranchiseeBillAndLedgerForInvoice } from '@/lib/accounting-server';
import { markCapturedExtrasAsInvoiced } from '@/lib/captured-extras-server';
import { validateInvoiceLineItemsTotal } from '@/lib/invoice-line-validation';
import { computeInvoiceDiff, logInvoiceActivity } from '@/lib/invoice-activity-server';
import {
  detectInvoiceRateChanges,
  notifyAndLogInvoiceRateChanges,
} from '@/lib/invoice-rate-change-server';
import { isInvoicePeriodLockedServer } from '@/lib/invoice-period-lock-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const isFuelSurchargeItem = (item: any): boolean => {
  const id = String(item?.itemId || '').toLowerCase().trim();
  const code = String(item?.itemCode || item?.code || '').toLowerCase().trim();
  const name = String(item?.itemName || item?.service || item?.displayName || '').toLowerCase().trim();
  return (
    id === 'fuel_surcharge' ||
    id.includes('fuel_surcharge') ||
    code === 'fuel_surcharge' ||
    code.includes('fuel_surcharge') ||
    name.includes('fuel surcharge')
  );
};

const isAdminFeeItem = (item: any): boolean => {
  const id = String(item?.itemId || '').toLowerCase().trim();
  const code = String(item?.itemCode || item?.code || '').toLowerCase().trim();
  const name = String(item?.itemName || item?.service || item?.displayName || '').toLowerCase().trim();
  return (
    id === '10909' ||
    code === 'admin fee' ||
    name === 'account administration fee' ||
    name === 'admin fee' ||
    name.includes('administration fee')
  );
};

async function handleInvoiceUpdate(req: NextRequest) {
  try {
    const body = await req.json();

    const {
      companyId,
      customerId,
      invoiceId,
      firestoreInvoiceDocId,
      lines,
      removedLines,
      adminFeeRows,
      includeAdminFee,
      includeFuelSurcharge,
      fuelSurchargePercent,
      fuelSurchargeAmount,
      customerPo,
      poNumber,
      periodStartDate,
      periodEndDate,
      invoiceDate,
      dueDate,
      terms,
      customerInvoiceTerms,
      invoiceType,
      location,
      department,
      billingAddress,
      companyAbn,
      maapBankAcctNo,
      replaceAllLines = true,
      requestorUid,
      requestorRole,
      requestorName,
      requestorEmail,
    } = body || {};

    // 1. Security / Role Authorization
    const apiKeyHeader = req.headers.get('x-api-key');
    const { searchParams } = new URL(req.url);
    const apiKeyQuery = searchParams.get('api_key');
    const providedKey = apiKeyHeader || apiKeyQuery;
    const API_KEY = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

    let isAllowedUser = Boolean(API_KEY && providedKey === API_KEY);
    let requestorUserData: any = null;

    if (!isAllowedUser) {
      const normalizedRole = String(requestorRole || '').trim().toLowerCase();
      const reqEmail = String(requestorEmail || '').trim().toLowerCase();
      isAllowedUser = ALLOWED_CUSTOMER_INVOICING_EMAILS.some(
        (e) => e.toLowerCase().trim() === reqEmail
      );

      if (requestorUid) {
        const userDoc = await db.collection('users').doc(requestorUid).get();
        if (userDoc.exists) {
          const userData = { uid: requestorUid, ...userDoc.data() };
          requestorUserData = userData;
          isAllowedUser =
            canCreateCustomerInvoice(userData as any) ||
            isAllowedUser;
        }
      } else if (normalizedRole) {
        isAllowedUser =
          canCreateCustomerInvoice({
            role: requestorRole as any,
            activeRole: requestorRole as any,
            email: reqEmail,
          }) || isAllowedUser;
      }
    }

    if (!isAllowedUser) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: You do not have permission to edit customer invoices.',
        },
        { status: 403 }
      );
    }

    // 2. Validate invoiceId
    const cleanInvoiceId = String(invoiceId || firestoreInvoiceDocId || '')
      .trim()
      .replace(/^#/, '');

    if (!cleanInvoiceId) {
      return NextResponse.json(
        { success: false, error: 'Missing required field: invoiceId' },
        { status: 400 }
      );
    }

    // 3. Locate Existing Company & Invoice Document in Firestore
    let resolvedCompanyDocId = String(companyId || customerId || '').trim();
    let companyDocRef: FirebaseFirestore.DocumentReference | null = null;
    let companyDocSnap: FirebaseFirestore.DocumentSnapshot | null = null;
    let invoiceDocRef: FirebaseFirestore.DocumentReference | null = null;
    let existingInvoiceData: Record<string, any> = {};

    const matchesTargetInvoice = (docId: string, data: any): boolean => {
      const candidates = [
        docId,
        data?.invoiceInternalID,
        data?.invoiceDocumentID,
        data?.documentId,
        data?.invoiceNum,
        data?.id,
      ];
      const targets = [cleanInvoiceId, String(firestoreInvoiceDocId || '').trim().replace(/^#/, '')]
        .filter(Boolean)
        .map((t) => t.toLowerCase());
      return candidates.some(
        (c) => c != null && targets.includes(String(c).replace(/^#/, '').trim().toLowerCase())
      );
    };

    if (resolvedCompanyDocId && resolvedCompanyDocId !== 'any') {
      companyDocRef = db.collection('companies').doc(resolvedCompanyDocId);
      companyDocSnap = await companyDocRef.get();

      if (!companyDocSnap.exists) {
        let querySnap = await db
          .collection('companies')
          .where('internalid', '==', resolvedCompanyDocId)
          .limit(1)
          .get();
        if (querySnap.empty && !isNaN(Number(resolvedCompanyDocId))) {
          querySnap = await db
            .collection('companies')
            .where('internalid', '==', Number(resolvedCompanyDocId))
            .limit(1)
            .get();
        }
        if (querySnap.empty && customerId) {
          querySnap = await db
            .collection('companies')
            .where('customerEntityId', '==', String(customerId))
            .limit(1)
            .get();
        }

        if (!querySnap.empty) {
          resolvedCompanyDocId = querySnap.docs[0].id;
          companyDocRef = db.collection('companies').doc(resolvedCompanyDocId);
          companyDocSnap = querySnap.docs[0];
        } else {
          const leadDocRef = db.collection('leads').doc(resolvedCompanyDocId);
          const leadDocSnap = await leadDocRef.get();
          if (leadDocSnap.exists) {
            companyDocRef = leadDocRef;
            companyDocSnap = leadDocSnap;
          }
        }
      }

      if (companyDocRef) {
        const invoicesRef = companyDocRef.collection('invoices');
        const candidateDocIds = Array.from(
          new Set([String(firestoreInvoiceDocId || '').trim(), cleanInvoiceId].filter(Boolean))
        );
        for (const cid of candidateDocIds) {
          const directSnap = await invoicesRef.doc(cid).get();
          if (directSnap.exists) {
            invoiceDocRef = directSnap.ref;
            existingInvoiceData = directSnap.data() || {};
            break;
          }
        }

        if (!invoiceDocRef) {
          const allSnap = await invoicesRef.get();
          const matchedDoc = allSnap.docs.find((d) => matchesTargetInvoice(d.id, d.data()));
          if (matchedDoc) {
            invoiceDocRef = matchedDoc.ref;
            existingInvoiceData = matchedDoc.data() || {};
          }
        }
      }
    }

    // Fallback: search collectionGroup('invoices') if invoice wasn't found under companyId
    if (!invoiceDocRef) {
      try {
        const cgSnap = await db.collectionGroup('invoices').get();
        for (const d of cgSnap.docs) {
          if (matchesTargetInvoice(d.id, d.data())) {
            invoiceDocRef = d.ref;
            existingInvoiceData = d.data() || {};
            const parentDocRef = d.ref.parent?.parent;
            if (parentDocRef) {
              companyDocRef = parentDocRef;
              resolvedCompanyDocId = parentDocRef.id;
              companyDocSnap = await parentDocRef.get();
            }
            break;
          }
        }
      } catch (cgErr) {
        console.warn('[API /api/invoices/update] collectionGroup fallback warning:', cgErr);
      }
    }

    // 3a. Enforce Franchisee restrictions on NP - and Dashback invoices
    const compDataForAuth = companyDocSnap?.exists ? companyDocSnap.data() || {} : {};
    const isFranchiseeRequestor = isFranchiseeRole(
      requestorUserData || {
        role: requestorRole as any,
        activeRole: requestorRole as any,
      }
    );
    if (isFranchiseeRequestor && isNpPrefixedCustomer(compDataForAuth)) {
      return NextResponse.json(
        {
          success: false,
          isLocked: true,
          error: 'Franchisee users are not permitted to edit invoices for NP - customers.',
        },
        { status: 403 }
      );
    }
    if (
      isFranchiseeRequestor &&
      isDashbackCustomer(compDataForAuth, existingInvoiceData)
    ) {
      return NextResponse.json(
        {
          success: false,
          isLocked: true,
          error:
            'Dashback service invoices are auto-generated in NetSuite and cannot be edited by franchisee users.',
        },
        { status: 403 }
      );
    }

    // 3a-bis. Enforce Hard Period Lock (historical or closed billing months cannot be edited by anyone)
    const periodCheck = await isInvoicePeriodLockedServer(
      db,
      existingInvoiceData,
      String(periodStartDate || invoiceDate || '')
    );
    if (periodCheck.locked) {
      return NextResponse.json(
        {
          success: false,
          error: `This invoice belongs to a closed/locked billing period (${periodCheck.billingMonth || 'historical'}) and cannot be edited. Issue a Credit Memo for adjustments.`,
        },
        { status: 403 }
      );
    }

    // 3b. Enforce Monthly Invoicing Lock: locked invoices cannot be changed or updated
    let isInvoiceLocked = Boolean(existingInvoiceData?.isLocked);
    if (!isInvoiceLocked) {
      const compData = companyDocSnap?.exists ? companyDocSnap.data() || {} : {};
      const franchiseeNameForCheck = String(
        compData.franchisee || existingInvoiceData?.franchisee || ''
      ).trim();
      const rawDate =
        existingInvoiceData?.billingMonth ||
        existingInvoiceData?.periodStartDate ||
        existingInvoiceData?.invoiceDate ||
        periodStartDate ||
        invoiceDate ||
        '';
      let invBillingMonth = '';
      if (typeof rawDate === 'string') {
        const isoM = rawDate.match(/^(\d{4})-(\d{2})/);
        const dmyM = rawDate.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
        if (isoM) invBillingMonth = `${isoM[1]}-${isoM[2]}`;
        else if (dmyM) invBillingMonth = `${dmyM[3]}-${String(Number(dmyM[2])).padStart(2, '0')}`;
      }
      if (franchiseeNameForCheck && invBillingMonth) {
        const completionKey = `${franchiseeNameForCheck
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '_')}_${invBillingMonth}`;
        const compDoc = await db
          .collection('franchisee_invoicing_completions')
          .doc(completionKey)
          .get()
          .catch(() => null);
        if (compDoc?.exists) {
          isInvoiceLocked = true;
        }
      }
    }

    const isSuperAdminRequestor = Boolean(
      (requestorUid && SUPER_ADMIN_UIDS.includes(String(requestorUid).trim())) ||
      requestorUserData?.superAdmin ||
      requestorUserData?.isSuperAdmin ||
      (requestorUserData &&
        ['superadmin', 'super user'].includes(
          String(
            requestorUserData.activeRole ||
            requestorUserData.defaultRole ||
            requestorUserData.role ||
            ''
          )
            .trim()
            .toLowerCase()
        ))
    );

    let canEditLocked = isSuperAdminRequestor;
    if (isInvoiceLocked && !canEditLocked) {
      const effectiveRequestorProfile = requestorUserData || {
        role: requestorRole as any,
        activeRole: requestorRole as any,
      };
      // Only query franchisees if the requestor holds a Finance / Finance Manager / Admin role
      if (canEditLockedHeadOfficeInvoice(effectiveRequestorProfile, false, true)) {
        const franchiseeNameForOwnership = String(
          compDataForAuth.franchisee || existingInvoiceData?.franchisee || ''
        ).trim();
        const franchiseeIdForOwnership = String(
          compDataForAuth.franchiseeId || existingInvoiceData?.franchiseeId || ''
        ).trim();

        let isHeadOfficeOwned =
          (existingInvoiceData as any)?.isCompanyOwned === true ||
          isCompanyOwnedFranchisee(null, franchiseeNameForOwnership);

        if (!isHeadOfficeOwned && franchiseeIdForOwnership) {
          const franDoc = await db
            .collection('franchisees')
            .doc(franchiseeIdForOwnership)
            .get()
            .catch(() => null);
          if (franDoc?.exists && isCompanyOwnedFranchisee(franDoc.data(), franchiseeNameForOwnership)) {
            isHeadOfficeOwned = true;
          }
        }

        if (!isHeadOfficeOwned && franchiseeNameForOwnership) {
          const franQuery = await db
            .collection('franchisees')
            .where('name', '==', franchiseeNameForOwnership)
            .limit(1)
            .get()
            .catch(() => null);
          const matchedDoc = franQuery?.docs?.[0];
          if (matchedDoc?.exists && isCompanyOwnedFranchisee(matchedDoc.data(), franchiseeNameForOwnership)) {
            isHeadOfficeOwned = true;
          }
        }

        canEditLocked = canEditLockedHeadOfficeInvoice(
          effectiveRequestorProfile,
          false,
          isHeadOfficeOwned
        );
      }
    }

    if (isInvoiceLocked && !canEditLocked) {
      return NextResponse.json(
        {
          success: false,
          isLocked: true,
          error:
            'This invoice is locked because monthly invoicing has been completed and confirmed for this period. It cannot be changed or updated.',
        },
        { status: 423 }
      );
    }

    // Resolve NetSuite Internal Invoice ID (prefer invoiceInternalID if stored on the invoice)
    const targetNetSuiteInvoiceId = String(
      existingInvoiceData.invoiceInternalID ||
      invoiceId ||
      existingInvoiceData.invoiceDocumentID ||
      existingInvoiceData.id ||
      cleanInvoiceId
    )
      .trim()
      .replace(/^#/, '');

    // 4. Fetch Firestore 'services' collection for canonical itemId & itemName resolution
    let firestoreServices: any[] = [];
    try {
      const servicesSnap = await db.collection('services').get();
      if (!servicesSnap.empty) {
        firestoreServices = servicesSnap.docs.map((d) => ({ docId: d.id, ...d.data() }));
      }
    } catch (sErr) {
      console.warn('[API /api/invoices/update] Warning: Could not fetch services collection:', sErr);
    }

    const resolveLineIdentity = (l: any) => {
      const candidateCode = String(l.itemCode || l.code || l.itemName || l.service || '').trim();
      const candidateName = String(l.itemName || l.service || l.displayName || '').trim();
      const candidateId = String(l.itemId || '').trim();

      const matched = firestoreServices.find((srv) => {
        const srvCode = String(srv.code || '').trim().toLowerCase();
        const srvNetsuiteName = String(srv.netsuiteItemName || srv.name || '').trim().toLowerCase();
        const srvId = String(srv.netsuiteItemId || srv.id || srv.docId || '').trim();

        if (srvCode && (srvCode === candidateCode.toLowerCase() || srvCode === candidateName.toLowerCase())) {
          return true;
        }
        if (
          srvNetsuiteName &&
          (srvNetsuiteName === candidateName.toLowerCase() || srvNetsuiteName === candidateCode.toLowerCase())
        ) {
          return true;
        }
        if (srvId && candidateId && srvId === candidateId) return true;
        return false;
      });

      const catalogMatch = resolveServiceCatalogItem(
        candidateCode || candidateName || candidateId,
        firestoreServices
      );

      const finalItemId = matched?.netsuiteItemId
        ? String(matched.netsuiteItemId).trim()
        : matched?.id
          ? String(matched.id).trim()
          : catalogMatch?.netsuiteItemId
            ? String(catalogMatch.netsuiteItemId).trim()
            : catalogMatch?.itemId
              ? String(catalogMatch.itemId).trim()
              : candidateId;

      const finalItemName = matched?.netsuiteItemName
        ? String(matched.netsuiteItemName).trim()
        : matched?.name
          ? String(matched.name).trim()
          : catalogMatch?.netsuiteItemName
            ? String(catalogMatch.netsuiteItemName).trim()
            : catalogMatch?.itemName
              ? String(catalogMatch.itemName).trim()
              : candidateName || 'Service';

      const finalCode = matched?.code
        ? String(matched.code).trim()
        : catalogMatch?.code
          ? String(catalogMatch.code).trim()
          : candidateCode || finalItemName;

      const qNum = typeof l.qty === 'number' ? l.qty : parseFloat(String(l.qty ?? '0'));
      const rNum = typeof l.rate === 'number' ? l.rate : parseFloat(String(l.rate ?? '0'));
      const safeQty = isNaN(qNum) ? 0 : Math.max(0, qNum);
      const safeRate = isNaN(rNum) ? 0 : Math.max(0, rNum);
      const rawAmt = typeof l.amount === 'number'
        ? l.amount
        : l.totalAmount !== undefined
          ? parseFloat(String(l.totalAmount))
          : parseFloat(String(l.amount ?? ''));
      const safeAmt = safeQty === 0
        ? 0
        : !isNaN(rawAmt)
          ? rawAmt
          : Number((safeQty * safeRate).toFixed(2));

      return {
        qty: String(safeQty),
        qtyNum: safeQty,
        amount: safeAmt.toFixed(2),
        amountNum: safeAmt,
        itemId: finalItemId,
        itemName: finalItemName,
        code: finalCode,
        itemType: l.itemType || catalogMatch?.itemType || 'service',
        rate: safeRate.toFixed(2),
        rateNum: safeRate,
        itemDetails: String(l.itemDetails || '').trim(),
        frequency: l.frequency || '',
        rateType: l.rateType === 'monthly' || l.rateType === 'per_service' ? l.rateType : undefined,
        updateRateMovingForward: l.updateRateMovingForward,
        gstApplicable: l.gstApplicable ?? catalogMatch?.gstApplicable ?? 'Yes',
      };
    };

    // Filter out fuel surcharge and admin fee from standard lines
    const rawInputLines = Array.isArray(lines) ? lines : [];
    const nonFuelInputLines = rawInputLines.filter(
      (l: any) => !isFuelSurchargeItem(l) && !isAdminFeeItem(l)
    );

    const resolvedInputLines = nonFuelInputLines.map(resolveLineIdentity);

    const lineValidation = validateInvoiceLineItemsTotal(resolvedInputLines, { mode: 'update' });
    if (!lineValidation.valid) {
      return NextResponse.json(
        { success: false, error: lineValidation.error },
        { status: 400 }
      );
    }

    // Build map of lines to send to NetSuite (keyed by itemId so removed items can be sent with qty "0")
    const netSuiteLinesByItemId = new Map<
      string,
      {
        qty: string;
        amount: string;
        itemId: string;
        itemName: string;
        rate: string;
        itemDetails: string;
      }
    >();

    for (const rl of resolvedInputLines) {
      netSuiteLinesByItemId.set(rl.itemId, {
        qty: rl.qty,
        amount: rl.amount,
        itemId: rl.itemId,
        itemName: rl.itemName,
        rate: rl.rate,
        itemDetails: rl.itemDetails,
      });
    }

    // Include explicitly passed removedLines with qty "0" and amount "0.00"
    if (Array.isArray(removedLines)) {
      for (const rem of removedLines) {
        if (isFuelSurchargeItem(rem) || isAdminFeeItem(rem)) continue;
        const resolvedRem = resolveLineIdentity({ ...rem, qty: 0, amount: 0 });
        if (!netSuiteLinesByItemId.has(resolvedRem.itemId)) {
          netSuiteLinesByItemId.set(resolvedRem.itemId, {
            qty: '0',
            amount: '0.00',
            itemId: resolvedRem.itemId,
            itemName: resolvedRem.itemName,
            rate: resolvedRem.rate,
            itemDetails: resolvedRem.itemDetails,
          });
        }
      }
    }

    // Also check existing invoice items in Firestore: any item that was on the invoice previously
    // but is no longer in the updated lines should be sent with qty "0" so NetSuite removes it.
    if (replaceAllLines && Array.isArray(existingInvoiceData.items)) {
      for (const oldItem of existingInvoiceData.items) {
        if (!oldItem || isFuelSurchargeItem(oldItem) || isAdminFeeItem(oldItem)) continue;
        const resolvedOld = resolveLineIdentity({ ...oldItem, qty: 0, amount: 0 });
        if (resolvedOld.itemId && !netSuiteLinesByItemId.has(resolvedOld.itemId)) {
          netSuiteLinesByItemId.set(resolvedOld.itemId, {
            qty: '0',
            amount: '0.00',
            itemId: resolvedOld.itemId,
            itemName: resolvedOld.itemName,
            rate: resolvedOld.rate,
            itemDetails: resolvedOld.itemDetails,
          });
        }
      }
    }

    // Resolve Admin Fee rows
    let effectiveAdminFeeRows: Array<{ qty: string; rate: string }> = [];
    if (Array.isArray(adminFeeRows)) {
      effectiveAdminFeeRows = adminFeeRows.map((r: any) => ({
        qty: String(r.qty ?? '1'),
        rate: typeof r.rate === 'number' ? r.rate.toFixed(2) : String(r.rate || '9.00'),
      }));
    } else if (includeAdminFee === true) {
      effectiveAdminFeeRows = [{ qty: '1', rate: '9.00' }];
    } else if (includeAdminFee === false) {
      effectiveAdminFeeRows = [];
    } else if (Array.isArray(existingInvoiceData.adminFeeRows)) {
      effectiveAdminFeeRows = existingInvoiceData.adminFeeRows.map((r: any) => ({
        qty: String(r.qty ?? '1'),
        rate: typeof r.rate === 'number' ? r.rate.toFixed(2) : String(r.rate || '9.00'),
      }));
    }

    // 5. Dispatch to NetSuite updateCustomerInvoice API
    const netSuitePayload: UpdateCustomerInvoicePayload = {
      invoiceId: targetNetSuiteInvoiceId,
      lines: Array.from(netSuiteLinesByItemId.values()),
      adminFeeRows: effectiveAdminFeeRows,
    };

    console.log(
      '🚀 [API /api/invoices/update] Dispatching NetSuite Update Payload:',
      JSON.stringify(netSuitePayload, null, 2)
    );

    const netSuiteRes = await updateCustomerInvoiceInNetSuite(netSuitePayload);

    if (!netSuiteRes.success) {
      console.error('[API /api/invoices/update] NetSuite update failed:', {
        netSuitePayload,
        error: netSuiteRes.error,
        rawResponse: netSuiteRes.rawResponse,
      });
      // Do NOT update data in Firebase on failure
      return NextResponse.json(
        {
          success: false,
          error:
            netSuiteRes.error ||
            'The invoice was not updated successfully in NetSuite.',
          debugPayload: netSuitePayload,
          rawResponse: netSuiteRes.rawResponse,
        },
        { status: 400 }
      );
    }

    // 6. NetSuite Update Succeeded -> Update Invoice in Firebase
    // Active lines (items with 0 quantity are removed)
    const activeResolvedLines = resolvedInputLines.filter((l) => l.qtyNum > 0);
    const activeAdminFeeRows = effectiveAdminFeeRows.filter(
      (r) => parseFloat(String(r.qty || '0')) > 0
    );

    const linesTotal = activeResolvedLines.reduce((acc, l) => acc + l.amountNum, 0);

    const adminFeesTotal = activeAdminFeeRows.reduce((acc, r) => {
      const q = parseFloat(String(r.qty || '1'));
      const rate = parseFloat(String(r.rate || '9.00'));
      return acc + (isNaN(q) ? 1 : q) * (isNaN(rate) ? 0 : rate);
    }, 0);

    const effectiveIncludeFuel =
      includeFuelSurcharge !== undefined
        ? Boolean(includeFuelSurcharge)
        : Boolean(existingInvoiceData.includeFuelSurcharge);

    const rawFuelPercent =
      fuelSurchargePercent !== undefined
        ? fuelSurchargePercent
        : existingInvoiceData.fuelSurchargePercent ?? 0;
    const safeFuelSurchargePercent = isNaN(parseFloat(String(rawFuelPercent)))
      ? 0
      : parseFloat(String(rawFuelPercent));

    const fuelSurchargeBase = calculateFuelSurchargeBaseSubtotal(
      activeResolvedLines.map((l) => ({
        amount: l.amountNum,
        itemName: l.itemName,
        itemCode: l.code,
      })),
      adminFeesTotal
    );

    let safeFuelSurchargeAmount = 0;
    if (effectiveIncludeFuel && fuelSurchargeBase > 0) {
      if (fuelSurchargeAmount !== undefined) {
        const parsedFuelAmt = parseFloat(String(fuelSurchargeAmount));
        safeFuelSurchargeAmount = isNaN(parsedFuelAmt) ? 0 : parsedFuelAmt;
      } else if (safeFuelSurchargePercent > 0) {
        safeFuelSurchargeAmount = calculateFuelSurchargeAmount(
          fuelSurchargeBase,
          safeFuelSurchargePercent,
          true
        );
      } else if (existingInvoiceData.fuelSurchargeAmount) {
        const parsedExistingFuel = parseFloat(String(existingInvoiceData.fuelSurchargeAmount));
        safeFuelSurchargeAmount = isNaN(parsedExistingFuel) ? 0 : parsedExistingFuel;
      }
    }

    let linesGst = 0;
    activeResolvedLines.forEach((l) => {
      const isGst =
        l.gstApplicable === 'No' || l.gstApplicable === 'no' || l.gstApplicable === false
          ? false
          : true;
      if (isGst) {
        linesGst += l.amountNum * 0.1;
      }
    });

    const adminFeeGst = adminFeesTotal * 0.1;
    const fuelSurchargeGst = (effectiveIncludeFuel ? safeFuelSurchargeAmount : 0) * 0.1;
    const gstTotalNumber = Number((linesGst + adminFeeGst + fuelSurchargeGst).toFixed(2));
    const subtotalExGstNumber = Number(
      (linesTotal + adminFeesTotal + (effectiveIncludeFuel ? safeFuelSurchargeAmount : 0)).toFixed(2)
    );
    const invoiceTotalNumber = Number((subtotalExGstNumber + gstTotalNumber).toFixed(2));

    const normalizedItems: any[] = activeResolvedLines.map((l) => {
      const isGst =
        l.gstApplicable === 'No' || l.gstApplicable === 'no' || l.gstApplicable === false
          ? false
          : true;
      return {
        service: l.itemName || 'Service',
        itemName: l.itemName || 'Service',
        itemId: String(l.itemId || ''),
        itemCode: l.code || l.itemName || 'Service',
        rate: l.rateNum,
        qty: l.qtyNum,
        totalAmount: l.amountNum,
        itemDetails: l.itemDetails || '',
        ...(l.frequency ? { frequency: l.frequency } : {}),
        ...(l.rateType === 'monthly' || l.rateType === 'per_service' ? { rateType: l.rateType } : {}),
        gstApplicable: isGst ? 'Yes' : 'No',
        gstAmount: isGst ? Number((l.amountNum * 0.1).toFixed(2)) : 0,
      };
    });

    // Append Account Administration Fee to normalizedItems if active
    if (activeAdminFeeRows.length > 0) {
      const adminFeeService = firestoreServices.find(
        (s: any) =>
          String(s.code || '').toLowerCase().includes('admin') ||
          String(s.name || '').toLowerCase().includes('admin fee') ||
          String(s.netsuiteItemName || '').toLowerCase().includes('admin fee')
      );
      const adminFeeItemId = adminFeeService?.netsuiteItemId || adminFeeService?.id || '10909';

      activeAdminFeeRows.forEach((r) => {
        const qtyNum = parseFloat(String(r.qty || '1')) || 1;
        const rateNum = parseFloat(String(r.rate || '9.00')) || 9.0;
        const itemAmt = Number((qtyNum * rateNum).toFixed(2));
        normalizedItems.push({
          service: 'Account Administration Fee',
          itemName: 'Account Administration Fee',
          itemId: String(adminFeeItemId),
          rate: rateNum,
          qty: qtyNum,
          totalAmount: itemAmt,
          itemDetails: 'Standard monthly processing',
          gstApplicable: 'Yes',
          gstAmount: Number((itemAmt * 0.1).toFixed(2)),
        });
      });
    }

    // Append Fuel Surcharge to normalizedItems if active (internal only)
    if (effectiveIncludeFuel && safeFuelSurchargeAmount > 0) {
      normalizedItems.push({
        service: 'Fuel Surcharge',
        itemName: 'Fuel Surcharge',
        itemId: 'fuel_surcharge',
        rate: safeFuelSurchargeAmount,
        qty: 1,
        totalAmount: safeFuelSurchargeAmount,
        itemDetails: `${safeFuelSurchargePercent.toFixed(2)}% on invoice subtotal`,
        gstApplicable: 'Yes',
        gstAmount: Number((safeFuelSurchargeAmount * 0.1).toFixed(2)),
      });
    }

    const resolvedPo =
      customerPo !== undefined || poNumber !== undefined
        ? String(customerPo || poNumber || '').trim()
        : undefined;

    const updatePayload: Record<string, any> = {
      subtotal: subtotalExGstNumber,
      subtotalExGst: subtotalExGstNumber,
      gstTotal: gstTotalNumber,
      invoiceTotal: invoiceTotalNumber,
      totalIncGst: invoiceTotalNumber,
      items: normalizedItems,
      adminFeeRows: activeAdminFeeRows.map((r) => ({
        qty: Number(r.qty || 1),
        rate: Number(r.rate || 9.0),
      })),
      includeFuelSurcharge: effectiveIncludeFuel,
      fuelSurchargePercent: safeFuelSurchargePercent,
      fuelSurchargeAmount: safeFuelSurchargeAmount,
      syncedWithNetSuite: true,
      invoiceUpdated: netSuiteRes.invoiceUpdated ?? true,
      ...(netSuiteRes.invoiceTranId
        ? { invoiceDocumentID: String(netSuiteRes.invoiceTranId) }
        : {}),
      ...(netSuiteRes.lpoInvoiceUpdated !== undefined
        ? { lpoInvoiceUpdated: netSuiteRes.lpoInvoiceUpdated }
        : {}),
      ...(netSuiteRes.lpoInvoiceId
        ? { lpoInvoiceId: String(netSuiteRes.lpoInvoiceId) }
        : {}),
      ...(resolvedPo !== undefined
        ? { customerPO: resolvedPo || null, poNumber: resolvedPo || null }
        : {}),
      ...(periodStartDate ? { periodStartDate: String(periodStartDate) } : {}),
      ...(periodEndDate ? { periodEndDate: String(periodEndDate) } : {}),
      ...(invoiceDate ? { invoiceDate: String(invoiceDate) } : {}),
      ...(dueDate ? { dueDate: String(dueDate), invoiceDueDate: String(dueDate) } : {}),
      ...(terms || customerInvoiceTerms
        ? {
          terms: String(customerInvoiceTerms || terms),
          customerInvoiceTerms: String(customerInvoiceTerms || terms),
        }
        : {}),
      ...(invoiceType
        ? {
          invoiceType: (() => {
            const raw = String(invoiceType).trim();
            const lower = raw.toLowerCase();
            return !raw ||
              raw === '- None -' ||
              lower === 'service invoice' ||
              lower === 'serivce invoice' ||
              lower === 'serivce' ||
              lower === 'standard service'
              ? 'Service'
              : raw;
          })(),
        }
        : {}),
      ...(location !== undefined ? { location: location ? String(location) : null } : {}),
      ...(department !== undefined ? { department: department ? String(department) : null } : {}),
      ...(billingAddress
        ? { billingAddress, companyAddress: billingAddress }
        : {}),
      ...(companyAbn !== undefined
        ? { abn: companyAbn || null, companyAbn: companyAbn || null }
        : {}),
      ...(existingInvoiceData.maapBankAcctNo ||
        maapBankAcctNo ||
        companyDocSnap?.data()?.maapBankAcctNo ||
        companyDocSnap?.data()?.maap_bank_acct_no
        ? {
          maapBankAcctNo: String(
            existingInvoiceData.maapBankAcctNo ||
            maapBankAcctNo ||
            companyDocSnap?.data()?.maapBankAcctNo ||
            companyDocSnap?.data()?.maap_bank_acct_no ||
            ''
          ).trim(),
        }
        : {}),
      updatedByUser: {
        uid: requestorUid || null,
        name: requestorName || 'Administrator',
        role: requestorRole || 'Admin',
      },
      updatedAt: new Date().toISOString(),
    };

    // Save to Firestore invoice document
    if (invoiceDocRef) {
      await invoiceDocRef.set(updatePayload, { merge: true });
    } else if (companyDocRef) {
      invoiceDocRef = companyDocRef.collection('invoices').doc(String(netSuiteRes.invoiceId));
      await invoiceDocRef.set(
        {
          id: String(netSuiteRes.invoiceId),
          documentId: String(netSuiteRes.invoiceId),
          invoiceDocumentID: String(netSuiteRes.invoiceTranId || netSuiteRes.invoiceId),
          invoiceInternalID: String(netSuiteRes.invoiceId),
          invoiceStatus: 'Open',
          status: 'Open',
          ...updatePayload,
        },
        { merge: true }
      );
    }

    // Also update mirror in 'leads' collection if present
    if (resolvedCompanyDocId && invoiceDocRef) {
      try {
        const mirrorLeadInvRef = db
          .collection('leads')
          .doc(resolvedCompanyDocId)
          .collection('invoices')
          .doc(invoiceDocRef.id);
        const mirrorSnap = await mirrorLeadInvRef.get();
        if (mirrorSnap.exists) {
          await mirrorLeadInvRef.set(updatePayload, { merge: true });
        }
      } catch {
        // Ignore mirror update errors
      }
    }

    // Update company's services array (and any associated lead's services) in Firestore if service lines were updated
    if (companyDocRef && companyDocSnap?.exists && activeResolvedLines.length > 0) {
      try {
        const primaryData = companyDocSnap.data() || {};
        const nowIso = new Date().toISOString();

        const mergeInvoiceLinesIntoServices = (existingServices: any[]) => {
          let list: any[] = deduplicateCompanyServices(
            Array.isArray(existingServices) ? [...existingServices] : [],
            firestoreServices
          );

          activeResolvedLines.forEach((l: any) => {
            if (l.isHistoricalSegment === true || l.updateRateMovingForward === false) {
              return;
            }
            const catMatch = resolveServiceCatalogItem(
              l.code || l.itemName || l.itemId,
              firestoreServices
            );
            if (l.itemType === 'extra' || catMatch?.itemType === 'extra') {
              return;
            }

            const identity = resolveCanonicalServiceIdentity(l, firestoreServices);
            const canonicalCode = identity.code || l.code || l.itemName;
            const freqRaw = l.frequency;
            const rateNum = l.rateNum;

            if (!canonicalCode) return;

            let freqValue: any = undefined;
            if (freqRaw !== undefined && freqRaw !== null && String(freqRaw).trim() !== '') {
              if (isFortnightlyFrequency(freqRaw)) {
                const norm = normalizeFrequencyDays(freqRaw);
                freqValue = Array.isArray(norm) && norm.length > 0 ? `Fortnightly (${norm.join(',')})` : 'Fortnightly';
              } else {
                const norm = normalizeFrequencyDays(freqRaw);
                if (norm === 'Adhoc') {
                  freqValue = 'Adhoc';
                } else if (Array.isArray(norm) && norm.length > 0) {
                  freqValue = norm;
                }
              }
            }

            const existingIdx = list.findIndex((s) =>
              areSameServiceItem(s, l, firestoreServices)
            );
            const shouldUpdateRate =
              l.updateRateMovingForward !== false && body.updateServiceRatesMovingForward !== false;
            const resolvedRateType =
              l.rateType === 'monthly' || l.rateType === 'per_service' ? l.rateType : undefined;

            if (existingIdx >= 0) {
              list[existingIdx] = {
                ...list[existingIdx],
                name: canonicalCode || list[existingIdx].name,
                frequency:
                  freqValue !== undefined
                    ? freqValue
                    : list[existingIdx].frequency,
                rate:
                  shouldUpdateRate && !isNaN(rateNum) && rateNum > 0
                    ? rateNum
                    : list[existingIdx].rate,
                ...(shouldUpdateRate && resolvedRateType ? { rateType: resolvedRateType } : {}),
              };
            } else {
              list.push({
                name: canonicalCode,
                frequency: freqValue || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
                rate: shouldUpdateRate && !isNaN(rateNum) && rateNum > 0 ? rateNum : 0,
                ...(shouldUpdateRate && resolvedRateType ? { rateType: resolvedRateType } : {}),
                startDate: nowIso.split('T')[0],
              });
            }
          });

          return deduplicateCompanyServices(list, firestoreServices);
        };

        const companySnapsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
        const leadSnapsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();

        if (companyDocRef.path.startsWith('companies/')) {
          companySnapsMap.set(companyDocSnap.id, companyDocSnap);
        } else if (companyDocRef.path.startsWith('leads/')) {
          leadSnapsMap.set(companyDocSnap.id, companyDocSnap);
        }

        const candidateDirectIds = Array.from(
          new Set(
            [
              resolvedCompanyDocId,
              companyId,
              customerId,
              primaryData.id,
              primaryData.leadId,
              primaryData.originalLeadId,
              primaryData.companyId,
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );

        for (const candId of candidateDirectIds) {
          if (!companySnapsMap.has(candId)) {
            const snap = await db.collection('companies').doc(candId).get().catch(() => null);
            if (snap?.exists) companySnapsMap.set(snap.id, snap);
          }
          if (!leadSnapsMap.has(candId)) {
            const snap = await db.collection('leads').doc(candId).get().catch(() => null);
            if (snap?.exists) leadSnapsMap.set(snap.id, snap);
          }
        }

        const allKnownData = [
          primaryData,
          ...Array.from(companySnapsMap.values()).map((s) => s.data() || {}),
          ...Array.from(leadSnapsMap.values()).map((s) => s.data() || {}),
        ];

        const prospectPlusIds = Array.from(
          new Set(allKnownData.map((d) => String(d.prospectPlusId || '').trim()).filter(Boolean))
        );
        const internalIds = Array.from(
          new Set(
            [
              ...allKnownData.flatMap((d) => [d.internalid, d.internalId, d.netsuiteId]),
              resolvedCompanyDocId,
              companyId,
              customerId,
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );
        const entityIds = Array.from(
          new Set(
            [
              ...allKnownData.flatMap((d) => [d.customerEntityId, d.entityId]),
              customerId,
            ]
              .map((v) => String(v || '').trim())
              .filter(Boolean)
          )
        );
        const salesRecordIds = Array.from(
          new Set(allKnownData.map((d) => String(d.salesRecordInternalId || '').trim()).filter(Boolean))
        );

        const queryCollectionByIdentifiers = async (
          colName: 'companies' | 'leads',
          targetMap: Map<string, FirebaseFirestore.DocumentSnapshot>
        ) => {
          const queries: Promise<FirebaseFirestore.QuerySnapshot | null>[] = [];
          for (const ppId of prospectPlusIds) {
            queries.push(db.collection(colName).where('prospectPlusId', '==', ppId).limit(5).get().catch(() => null));
          }
          for (const intId of internalIds) {
            queries.push(db.collection(colName).where('internalid', '==', intId).limit(5).get().catch(() => null));
            queries.push(db.collection(colName).where('internalId', '==', intId).limit(5).get().catch(() => null));
            if (!isNaN(Number(intId))) {
              const numVal = Number(intId);
              queries.push(db.collection(colName).where('internalid', '==', numVal).limit(5).get().catch(() => null));
              queries.push(db.collection(colName).where('internalId', '==', numVal).limit(5).get().catch(() => null));
            }
          }
          for (const entId of entityIds) {
            queries.push(db.collection(colName).where('customerEntityId', '==', entId).limit(5).get().catch(() => null));
            queries.push(db.collection(colName).where('entityId', '==', entId).limit(5).get().catch(() => null));
            if (!isNaN(Number(entId))) {
              const numVal = Number(entId);
              queries.push(db.collection(colName).where('customerEntityId', '==', numVal).limit(5).get().catch(() => null));
              queries.push(db.collection(colName).where('entityId', '==', numVal).limit(5).get().catch(() => null));
            }
          }
          for (const srId of salesRecordIds) {
            queries.push(db.collection(colName).where('salesRecordInternalId', '==', srId).limit(5).get().catch(() => null));
            if (!isNaN(Number(srId))) {
              queries.push(db.collection(colName).where('salesRecordInternalId', '==', Number(srId)).limit(5).get().catch(() => null));
            }
          }

          if (queries.length > 0) {
            const snaps = await Promise.all(queries);
            for (const snap of snaps) {
              if (!snap || snap.empty) continue;
              for (const docSnap of snap.docs) {
                if (!targetMap.has(docSnap.id)) {
                  targetMap.set(docSnap.id, docSnap);
                }
              }
            }
          }
        };

        if (companySnapsMap.size === 0) {
          await queryCollectionByIdentifiers('companies', companySnapsMap);
        }
        await queryCollectionByIdentifiers('leads', leadSnapsMap);

        let updatedCompanyServicesFallback: any[] = mergeInvoiceLinesIntoServices(primaryData.services);

        for (const [, compSnap] of companySnapsMap.entries()) {
          const compData = compSnap.data() || {};
          if (isLostCustomerOrLead(compData as any)) {
            continue;
          }
          const updatedCompServices = mergeInvoiceLinesIntoServices(compData.services);
          if (updatedCompServices.length > 0) {
            updatedCompanyServicesFallback = updatedCompServices;
            const compMrr = calculateMonthlyValue({ ...compData, services: updatedCompServices, customerStatus: 'Won' }, true);
            await compSnap.ref.set(
              {
                services: updatedCompServices,
                monthlyValue: compMrr,
                mrr: compMrr,
                estimatedMrr: compMrr,
                updatedAt: nowIso,
              },
              { merge: true }
            );
          }
        }

        for (const [, leadSnap] of leadSnapsMap.entries()) {
          const leadData = leadSnap.data() || {};
          if (isLostCustomerOrLead(leadData as any)) {
            continue;
          }
          const baseLeadServices =
            Array.isArray(leadData.services) && leadData.services.length > 0
              ? leadData.services
              : updatedCompanyServicesFallback;
          const updatedLeadServices = mergeInvoiceLinesIntoServices(baseLeadServices);
          if (updatedLeadServices.length > 0) {
            const leadMrr = calculateMonthlyValue({ ...leadData, services: updatedLeadServices, customerStatus: 'Won' }, true);
            await leadSnap.ref.set(
              {
                services: updatedLeadServices,
                monthlyValue: leadMrr,
                mrr: leadMrr,
                estimatedMrr: leadMrr,
                updatedAt: nowIso,
              },
              { merge: true }
            );
          }
        }
      } catch (svcErr) {
        console.warn('[API /api/invoices/update] Warning updating company services:', svcErr);
      }
    }

    // Record activity log
    if (companyDocRef) {
      try {
        await companyDocRef.collection('activity').add({
          type: 'Update',
          notes: `Updated NetSuite Invoice #${netSuiteRes.invoiceId}. Updated Total: $${invoiceTotalNumber.toFixed(2)} (${normalizedItems.length} line item${normalizedItems.length === 1 ? '' : 's'}).`,
          author: requestorName || 'Administrator',
          date: new Date().toISOString(),
          isAutomated: false,
          source: 'manual_invoice_update',
        });
      } catch (actErr) {
        console.warn('[API /api/invoices/update] Could not record activity entry:', actErr);
      }

      const invoiceDiffs = computeInvoiceDiff(existingInvoiceData, {
        ...existingInvoiceData,
        ...updatePayload,
      });
      await logInvoiceActivity(db, {
        companyId: resolvedCompanyDocId || companyDocRef.id,
        invoiceId: invoiceDocRef?.id || String(netSuiteRes.invoiceId),
        type: 'Update',
        source: providedKey ? 'api' : 'app_ui',
        notes:
          invoiceDiffs.length > 0
            ? invoiceDiffs.map((d) => `${d.label} (${d.oldValue} → ${d.newValue})`).join('; ')
            : `Updated Invoice #${netSuiteRes.invoiceId} — Total: $${invoiceTotalNumber.toFixed(2)} (${normalizedItems.length} line items).`,
        changes: invoiceDiffs,
        author: requestorName,
        authorEmail: requestorEmail,
        requestorUid,
      });

      // Detect item rate changes, log dedicated rate-change activity on invoice & company, and email mailplusit@mailplus.com.au
      try {
        const preUpdateCompanyData = companyDocSnap?.exists ? companyDocSnap.data() || {} : {};
        const existingInvItems = Array.isArray(existingInvoiceData?.items)
          ? existingInvoiceData.items
          : Array.isArray(existingInvoiceData?.lineItems)
            ? existingInvoiceData.lineItems
            : [];
        const rateChanges = detectInvoiceRateChanges({
          mode: 'update',
          submittedLines: activeResolvedLines,
          companyServices: Array.isArray(preUpdateCompanyData.services)
            ? preUpdateCompanyData.services
            : [],
          existingInvoiceItems: existingInvItems,
          firestoreServices,
          updateServiceRatesMovingForward: body.updateServiceRatesMovingForward,
        });

        if (rateChanges.length > 0) {
          await notifyAndLogInvoiceRateChanges(db, {
            mode: 'update',
            companyId: resolvedCompanyDocId || companyDocRef.id,
            companyName: String(
              preUpdateCompanyData.companyName ||
                existingInvoiceData?.companyName ||
                existingInvoiceData?.customerName ||
                'Customer'
            ).trim(),
            franchiseeId: String(
              existingInvoiceData?.franchiseeId ||
                preUpdateCompanyData.franchisee_id ||
                preUpdateCompanyData.franchiseeId ||
                ''
            ).trim() || undefined,
            franchiseeName: String(
              existingInvoiceData?.franchiseeName ||
                preUpdateCompanyData.franchisee ||
                preUpdateCompanyData.franchiseeName ||
                ''
            ).trim() || undefined,
            invoiceId: invoiceDocRef?.id || String(netSuiteRes.invoiceId),
            invoiceDocumentId: String(
              netSuiteRes.invoiceTranId ||
                existingInvoiceData?.invoiceDocumentID ||
                invoiceDocRef?.id ||
                netSuiteRes.invoiceId
            ),
            billingMonth: String(
              existingInvoiceData?.billingMonth || ''
            ).trim() || undefined,
            periodStartDate: String(
              periodStartDate || existingInvoiceData?.periodStartDate || ''
            ).trim() || undefined,
            periodEndDate: String(
              periodEndDate || existingInvoiceData?.periodEndDate || ''
            ).trim() || undefined,
            rateChanges,
            source: providedKey ? 'api' : 'app_ui',
            authorName: requestorName,
            authorEmail: requestorEmail,
            requestorUid,
            baseUrl: req.nextUrl?.origin,
          });
        }
      } catch (rateNotifyErr) {
        console.warn('[API /api/invoices/update] Failed to notify/log rate changes:', rateNotifyErr);
      }
    }

    const finalInvoiceSnap = invoiceDocRef ? await invoiceDocRef.get() : null;
    const finalInvoiceData = finalInvoiceSnap?.exists
      ? { id: finalInvoiceSnap.id, ...finalInvoiceSnap.data() }
      : { id: String(netSuiteRes.invoiceId), ...existingInvoiceData, ...updatePayload };

    // Automatically recalculate and update linked Franchisee Bill & GL Journal Entries
    let linkedBillData: any = null;
    try {
      const syncResult = await syncFranchiseeBillAndLedgerForInvoice(db, {
        invoiceId: String(netSuiteRes.invoiceId),
        invoiceData: {
          ...finalInvoiceData,
          companyId: resolvedCompanyDocId || (finalInvoiceData as any).companyId,
        },
        companyDocRef,
        firestoreServices,
      });
      linkedBillData = syncResult.bill;
    } catch (billErr) {
      console.warn('[API /api/invoices/update] Could not sync linked franchisee bill:', billErr);
    }

    // Mark any mobile-captured extras included on this invoice update as 'invoiced'
    try {
      await markCapturedExtrasAsInvoiced(db, {
        capturedExtraIds: body.capturedExtraIds,
        items: Array.isArray(body.items) ? body.items : [],
        invoiceId: String(netSuiteRes.invoiceId),
      });
    } catch (capErr) {
      console.warn('[API /api/invoices/update] Could not mark captured_extras as invoiced:', capErr);
    }

    return NextResponse.json({
      success: true,
      invoiceUpdated: netSuiteRes.invoiceUpdated ?? true,
      invoiceId: String(netSuiteRes.invoiceId),
      invoiceTranId: netSuiteRes.invoiceTranId || null,
      invoiceDocumentID:
        netSuiteRes.invoiceTranId ||
        (finalInvoiceData as any).invoiceDocumentID ||
        String(netSuiteRes.invoiceId),
      lpoInvoiceUpdated: netSuiteRes.lpoInvoiceUpdated,
      lpoInvoiceId: netSuiteRes.lpoInvoiceId,
      companyId: resolvedCompanyDocId,
      invoice: {
        ...finalInvoiceData,
        ...(linkedBillData
          ? {
            linkedBillId: linkedBillData.id,
          }
          : {}),
      },
      linkedBill: linkedBillData,
    });
  } catch (err: any) {
    console.error('[Invoice Update API Error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'An unexpected server error occurred while updating invoice' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return handleInvoiceUpdate(req);
}

export async function PUT(req: NextRequest) {
  return handleInvoiceUpdate(req);
}

export async function PATCH(req: NextRequest) {
  return handleInvoiceUpdate(req);
}
