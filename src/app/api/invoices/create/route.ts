import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { createCustomerInvoiceInNetSuite, CreateCustomerInvoicePayload } from '@/services/netsuite-invoice-proxy';
import { isFortnightlyFrequency, normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import { ALLOWED_CUSTOMER_INVOICING_EMAILS } from '@/lib/constants';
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
import { canAccessCustomerInvoicing, isFranchiseeRole, isLostCustomerOrLead } from '@/lib/lead-permissions';
import { isDashbackCustomer, isNpPrefixedCustomer } from '@/lib/special-customer-utils';
import { getInvoiceLineItems } from '@/lib/utils';
import { validateCogsLineItemMemos, validateInvoiceLineItemsTotal } from '@/lib/invoice-line-validation';
import { syncFranchiseeBillAndLedgerForInvoice } from '@/lib/accounting-server';
import { markCapturedExtrasAsInvoiced } from '@/lib/captured-extras-server';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';
import {
  detectInvoiceRateChanges,
  notifyAndLogInvoiceRateChanges,
} from '@/lib/invoice-rate-change-server';
import { isBillingMonthPeriodLocked } from '@/lib/invoice-period-lock-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS = new Set([
  'resource',
  'resources',
  'service invoice',
  'serivce invoice',
  'standard service',
]);

function normalizeInvoiceTypeValue(typeVal?: any): string {
  const raw = String(typeVal || '').trim();
  const lower = raw.toLowerCase();
  if (
    !raw ||
    raw === '- None -' ||
    lower === 'service invoice' ||
    lower === 'serivce invoice' ||
    lower === 'serivce' ||
    lower === 'standard service'
  ) {
    return 'Service';
  }
  return raw;
}

function isServiceInvoiceType(typeVal?: any): boolean {
  const raw = String(typeVal || '').trim().toLowerCase();
  if (!raw || raw === '- none -') return true;
  if (
    raw === 'mp products' ||
    raw === 'mp product' ||
    raw.includes('mp products') ||
    raw === 'mp shop' ||
    raw.includes('mp shop') ||
    raw.includes('product') ||
    raw.includes('adhoc') ||
    raw.includes('consumable')
  ) {
    return false;
  }
  return (
    raw === 'service' ||
    raw === 'service invoice' ||
    raw === 'serivce invoice' ||
    raw === 'serivce' ||
    raw === 'standard service' ||
    raw.includes('service') ||
    raw.includes('serivce')
  );
}

function isExcludedServiceInvoiceRecord(invData: any): boolean {
  if (!invData || typeof invData !== 'object') return true;
  if (!isServiceInvoiceType(invData.invoiceType || invData.type || invData.invoice_type)) {
    return true;
  }

  const lineItems = getInvoiceLineItems(invData);
  if (lineItems.length === 0) {
    return true;
  }

  const hasExcludedNormalized = lineItems.some((item) => {
    const name = String(item.service || '').trim().toLowerCase();
    return EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS.has(name);
  });
  if (hasExcludedNormalized) {
    return true;
  }

  const rawItems =
    invData.items ??
    invData.lineItems ??
    invData.invoiceItems ??
    invData.lines ??
    invData.itemLines;
  if (Array.isArray(rawItems)) {
    for (const raw of rawItems) {
      if (!raw || typeof raw !== 'object') continue;
      const candidates = [
        raw.service,
        raw.itemName,
        raw.item,
        raw.name,
        raw.description,
        raw.serviceName,
        raw.product,
        raw.lineItem,
        raw.title,
      ];
      for (const c of candidates) {
        if (!c) continue;
        if (EXCLUDED_CUSTOMER_INVOICING_LINE_ITEMS.has(String(c).trim().toLowerCase())) {
          return true;
        }
      }
    }
  }

  return false;
}

function parseDateToYearMonth(dStr?: string | null): string {
  if (!dStr) return '';
  const clean = String(dStr).trim();
  if (!clean) return '';
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 7);
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      const m = parts[1].padStart(2, '0');
      const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
      if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
    }
  }
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }
  return '';
}

function extractInvoiceYearMonths(invData: any): string[] {
  const months = new Set<string>();
  for (const field of ['billingMonth', 'periodStartDate', 'periodEndDate', 'invoiceDate', 'tranDate']) {
    if (invData?.[field]) {
      const ym = parseDateToYearMonth(String(invData[field]));
      if (ym) months.add(ym);
    }
  }
  return Array.from(months);
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const {
      companyId,
      customerId,
      franchiseeId,
      franchiseeName,
      location,
      department,
      customerPo,
      poNumber,
      periodStartDate,
      periodEndDate,
      invoiceDate,
      tranDate,
      dueDate,
      terms,
      customerInvoiceTerms,
      maapBankAcctNo,
      invoiceType,
      lines,
      adminFeeRows,
      includeFuelSurcharge,
      fuelSurchargePercent,
      fuelSurchargeAmount,
      fuelSurchargeSource,
      fuelSurchargeSourceMonth,
      fuelSurchargeExactMatch,
      billingAddress,
      companyAbn,
      requestorUid,
      requestorRole,
      requestorName,
      requestorEmail
    } = body || {};

    const resolvedPoNumber = (customerPo || poNumber || '').trim();

    // 1. Role-based Security Validation (Allow Admins, Superadmins, and authorized Franchisees)
    const normalizedRole = String(requestorRole || '').trim().toLowerCase();
    const reqEmail = String(requestorEmail || '').trim().toLowerCase();
    let isAllowedUser = ALLOWED_CUSTOMER_INVOICING_EMAILS.some(
      (e) => e.toLowerCase().trim() === reqEmail
    );

    let requestorUserData: any = null;
    if (requestorUid) {
      const userDoc = await db.collection('users').doc(requestorUid).get();
      if (userDoc.exists) {
        requestorUserData = { uid: requestorUid, ...userDoc.data() };
        isAllowedUser = canCreateCustomerInvoice(requestorUserData as any);
      }
    } else if (normalizedRole !== 'franchisee') {
      isAllowedUser =
        canCreateCustomerInvoice({
          role: requestorRole as any,
          activeRole: requestorRole as any,
          email: reqEmail,
          franchisee: franchiseeName,
        }) || isAllowedUser;
    } else {
      isAllowedUser =
        canCreateCustomerInvoice({
          role: 'Franchisee',
          activeRole: 'Franchisee',
          email: reqEmail,
          franchisee: franchiseeName,
        }) || isAllowedUser;
    }

    if (!isAllowedUser) {
      return NextResponse.json(
        {
          success: false,
          error: 'Unauthorized: You do not have permission to create customer invoices.',
        },
        { status: 403 }
      );
    }

    // 2. Validate Required Fields
    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Missing required field: companyId' },
        { status: 400 }
      );
    }

    // Resolve Franchisee ID if missing or passed as string name
    let resolvedFranchiseeId = String(franchiseeId || '').trim();
    if (!resolvedFranchiseeId || isNaN(Number(resolvedFranchiseeId))) {
      try {
        let compDoc = await db.collection('companies').doc(companyId).get();
        if (!compDoc.exists) {
          compDoc = await db.collection('leads').doc(companyId).get();
        }
        const cData = compDoc.exists ? compDoc.data() : null;
        const candidateName = resolvedFranchiseeId || cData?.franchisee_id || cData?.franchisee || cData?.franchiseeName || '';

        if (cData?.franchisee_id && !isNaN(Number(cData.franchisee_id))) {
          resolvedFranchiseeId = String(cData.franchisee_id).trim();
        } else if (candidateName) {
          const fSnap = await db.collection('franchisees').get();
          const targetLower = candidateName.toLowerCase().trim();
          const cleanTarget = targetLower.replace(/mailplus|pty|ltd|nsw|vic|qld|wa|sa|act|tas/gi, '').replace(/[^a-z0-9]/g, ' ').trim();
          const targetTokens = cleanTarget.split(/\s+/).filter((t: string) => t.length >= 3);

          const matchedDoc = fSnap.docs.find((d: any) => {
            const fd = d.data();
            const fName = (fd.name || '').toLowerCase().trim();
            const fId = String(fd.internalId || d.id).trim();
            if (fId === candidateName || fName === targetLower) return true;
            if (fName.includes(targetLower) || targetLower.includes(fName)) return true;
            if (cleanTarget && fName.includes(cleanTarget)) return true;
            return targetTokens.some((token: string) => fName.includes(token));
          });

          if (matchedDoc) {
            resolvedFranchiseeId = String(matchedDoc.data().internalId || matchedDoc.id).trim();
          }
        }
      } catch (e) {
        console.warn('Server-side franchisee resolution fallback error:', e);
      }
    }

    if (!customerId || !resolvedFranchiseeId) {
      return NextResponse.json(
        { success: false, error: 'Missing required NetSuite customerId or franchiseeId' },
        { status: 400 }
      );
    }

    // Helper to identify fuel surcharge line items
    const isFuelSurchargeItem = (item: any) => {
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

    // Filter out any fuel surcharge line item so it is NOT passed to NetSuite API
    const nonFuelLines = (Array.isArray(lines) ? lines : []).filter((l: any) => !isFuelSurchargeItem(l));

    const lineValidation = validateInvoiceLineItemsTotal(lines);
    if (!lineValidation.valid) {
      return NextResponse.json(
        { success: false, error: lineValidation.error },
        { status: 400 }
      );
    }

    const cogsMemoValidation = validateCogsLineItemMemos(lines);
    if (!cogsMemoValidation.valid) {
      return NextResponse.json(
        { success: false, error: cogsMemoValidation.error },
        { status: 400 }
      );
    }

    if (!periodStartDate || !periodEndDate) {
      return NextResponse.json(
        { success: false, error: 'Both periodStartDate and periodEndDate are required (DD/MM/YYYY)' },
        { status: 400 }
      );
    }

    // 3. Resolve Service Line Items from Firestore 'services' collection
    let firestoreServices: any[] = [];
    try {
      const servicesSnap = await db.collection('services').get();
      if (!servicesSnap.empty) {
        firestoreServices = servicesSnap.docs.map(d => ({ docId: d.id, ...d.data() }));
      }
    } catch (sErr) {
      console.warn('[API /api/invoices/create] Warning: Could not fetch services collection:', sErr);
    }

    const resolvedLines = nonFuelLines.map((l: any) => {
      const candidateCode = String(l.itemCode || l.code || l.itemName || l.service || '').trim();
      const candidateName = String(l.itemName || l.service || l.displayName || '').trim();
      const candidateId = String(l.itemId || '').trim();

      // Find match in Firestore services collection
      const matched = firestoreServices.find(srv => {
        const srvCode = String(srv.code || '').trim().toLowerCase();
        const srvNetsuiteName = String(srv.netsuiteItemName || srv.name || '').trim().toLowerCase();
        const srvId = String(srv.netsuiteItemId || srv.id || srv.docId || '').trim();

        if (srvCode && (srvCode === candidateCode.toLowerCase() || srvCode === candidateName.toLowerCase())) return true;
        if (srvNetsuiteName && (srvNetsuiteName === candidateName.toLowerCase() || srvNetsuiteName === candidateCode.toLowerCase())) return true;
        if (srvId && srvId === candidateId) return true;
        return false;
      });

      const catalogMatch = resolveServiceCatalogItem(
        candidateCode || candidateName || candidateId,
        firestoreServices
      );

      // Priority: matched.netsuiteItemId -> matched.id -> catalogMatch.netsuiteItemId -> l.itemId
      const finalItemId = matched?.netsuiteItemId
        ? String(matched.netsuiteItemId).trim()
        : matched?.id
          ? String(matched.id).trim()
          : catalogMatch?.netsuiteItemId
            ? String(catalogMatch.netsuiteItemId).trim()
            : catalogMatch?.itemId
              ? String(catalogMatch.itemId).trim()
              : candidateId;

      // Priority: matched.netsuiteItemName -> matched.name -> catalogMatch.netsuiteItemName -> l.itemName
      const finalItemName = matched?.netsuiteItemName
        ? String(matched.netsuiteItemName).trim()
        : matched?.name
          ? String(matched.name).trim()
          : catalogMatch?.netsuiteItemName
            ? String(catalogMatch.netsuiteItemName).trim()
            : catalogMatch?.itemName
              ? String(catalogMatch.itemName).trim()
              : (candidateName || 'Service');

      const finalCode = matched?.code
        ? String(matched.code).trim()
        : catalogMatch?.code
          ? String(catalogMatch.code).trim()
          : (candidateCode || 'Service');

      return {
        qty: l.qty ?? '1',
        amount: l.amount ?? '0.00',
        itemId: finalItemId,
        itemName: finalItemName,
        code: finalCode,
        rate: l.rate ?? '0.00',
        itemDetails: l.itemDetails ?? ''
      };
    });

    console.log('🚀 [API /api/invoices/create] Resolved Line Items for NetSuite:', resolvedLines);

    // 4. Resolve Target Company Document in Firestore & Billing Month BEFORE dispatching to NetSuite
    let resolvedCompanyDocId = companyId;
    let companyDocRef = db.collection('companies').doc(companyId);
    let companyDocSnap = await companyDocRef.get();

    if (!companyDocSnap.exists) {
      // Try searching by internalid or customerEntityId
      let querySnap = await db.collection('companies').where('internalid', '==', companyId).limit(1).get();
      if (querySnap.empty && !isNaN(Number(companyId))) {
        querySnap = await db.collection('companies').where('internalid', '==', Number(companyId)).limit(1).get();
      }
      if (querySnap.empty) {
        querySnap = await db.collection('companies').where('customerEntityId', '==', String(customerId)).limit(1).get();
      }

      if (!querySnap.empty) {
        resolvedCompanyDocId = querySnap.docs[0].id;
        companyDocRef = db.collection('companies').doc(resolvedCompanyDocId);
        companyDocSnap = querySnap.docs[0];
      } else {
        // Check leads collection
        const leadDocRef = db.collection('leads').doc(companyId);
        const leadDocSnap = await leadDocRef.get();
        if (leadDocSnap.exists) {
          resolvedCompanyDocId = companyId;
          companyDocRef = leadDocRef;
          companyDocSnap = leadDocSnap;
        }
      }
    }

    const companyData = companyDocSnap.exists ? companyDocSnap.data() || {} : {};

    const isFranchiseeRequestor = isFranchiseeRole(
      requestorUserData || {
        role: requestorRole as any,
        activeRole: requestorRole as any,
      }
    );
    if (isFranchiseeRequestor && isNpPrefixedCustomer(companyData)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Franchisee users are not permitted to create invoices for NP - customers.',
        },
        { status: 403 }
      );
    }
    if (isFranchiseeRequestor && isDashbackCustomer(companyData, body)) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Dashback service invoices are auto-generated in NetSuite and cannot be created or edited by franchisee users.',
        },
        { status: 403 }
      );
    }
    const finalPoNumber = (
      resolvedPoNumber ||
      companyData.customerPO ||
      companyData.customerPo ||
      companyData.poNumber ||
      companyData.purchaseOrderNumber ||
      ''
    ).trim();

    const resolvedBillingMonth =
      parseDateToYearMonth(periodStartDate) ||
      parseDateToYearMonth(periodEndDate) ||
      parseDateToYearMonth(invoiceDate) ||
      new Date().toISOString().slice(0, 7);

    // 4. Enforce Period Lock: block creating invoices for any closed/locked billing month
    const periodLockCheck = await isBillingMonthPeriodLocked(db, resolvedBillingMonth);
    if (periodLockCheck.locked) {
      return NextResponse.json(
        {
          success: false,
          error: `Billing period ${resolvedBillingMonth} is closed and locked. New invoices cannot be created for locked periods.`,
        },
        { status: 403 }
      );
    }

    // 4a. Block creating new service invoices if monthly invoicing for this territory + month is locked
    if (isServiceInvoiceType(invoiceType)) {
      const franchiseeNameForCheck = String(companyData.franchisee || '').trim();
      if (franchiseeNameForCheck && resolvedBillingMonth) {
        const completionKey = `${franchiseeNameForCheck
          .toLowerCase()
          .replace(/[^a-z0-9_-]/g, '_')}_${resolvedBillingMonth}`;
        const compDoc = await db
          .collection('franchisee_invoicing_completions')
          .doc(completionKey)
          .get()
          .catch(() => null);
        if (compDoc?.exists) {
          return NextResponse.json(
            {
              success: false,
              isLocked: true,
              billingMonth: resolvedBillingMonth,
              error: `Monthly invoicing for ${resolvedBillingMonth} has been completed and locked for ${franchiseeNameForCheck}. New invoices cannot be created.`,
            },
            { status: 423 }
          );
        }
      }
    }

    // 4b. Prevent creating multiple service invoices for the same customer in the same billing month
    if (isServiceInvoiceType(invoiceType)) {
      const candidateRefs = [
        companyDocRef.collection('invoices'),
        ...(companyId && companyId !== resolvedCompanyDocId
          ? [db.collection('companies').doc(companyId).collection('invoices')]
          : []),
      ];

      for (const invCollectionRef of candidateRefs) {
        try {
          const existingSnap = await invCollectionRef.get();
          for (const docSnap of existingSnap.docs) {
            const invData = { id: docSnap.id, ...docSnap.data() };
            if (isExcludedServiceInvoiceRecord(invData)) continue;

            // Allow split-month invoicing across different franchisees when a customer transfers mid-month
            const invFranchiseeId = String(
              (invData as any).franchiseeId || (invData as any).franchisee_id || ''
            ).trim();
            if (resolvedFranchiseeId && invFranchiseeId && invFranchiseeId !== resolvedFranchiseeId) {
              continue;
            }

            const invMonths = extractInvoiceYearMonths(invData);
            if (invMonths.includes(resolvedBillingMonth)) {
              const existingInvoiceId = String(
                (invData as any).invoiceDocumentID ||
                (invData as any).documentId ||
                docSnap.id
              ).trim();
              const [yr, mo] = resolvedBillingMonth.split('-').map(Number);
              const monthLabel =
                yr && mo
                  ? new Date(yr, mo - 1, 1).toLocaleString('en-AU', {
                    month: 'long',
                    year: 'numeric',
                  })
                  : resolvedBillingMonth;

              console.warn(
                `⚠️ [API /api/invoices/create] Blocked duplicate service invoice for customer ${resolvedCompanyDocId} in ${resolvedBillingMonth} (existing invoice #${existingInvoiceId})`
              );

              return NextResponse.json(
                {
                  success: false,
                  alreadyInvoiced: true,
                  existingInvoiceId,
                  billingMonth: resolvedBillingMonth,
                  error: `A service invoice (#${existingInvoiceId}) has already been created for this customer for ${monthLabel}. Users cannot create multiple service invoices for the same month.`,
                },
                { status: 409 }
              );
            }
          }
        } catch (dupCheckErr) {
          console.warn('[API /api/invoices/create] Duplicate invoice check warning:', dupCheckErr);
        }
      }
    }

    // 5. Dispatch to NetSuite API Proxy (customerId matches companyId)
    // NOTE: NetSuite API does NOT accept the fuel surcharge line item; it is strictly excluded from netSuitePayload.lines
    const targetCustomerId = String(companyId || customerId).trim();

    const netSuitePayload: CreateCustomerInvoicePayload = {
      customerId: targetCustomerId,
      franchiseeId: String(resolvedFranchiseeId).trim(),
      ...(location ? { location: String(location).trim() } : {}),
      ...(department ? { department: String(department).trim() } : {}),
      ...(finalPoNumber ? { customerPo: finalPoNumber, poNumber: finalPoNumber } : {}),
      periodStartDate: String(periodStartDate).trim(),
      periodEndDate: String(periodEndDate).trim(),
      ...(invoiceDate || tranDate ? { invoiceDate: String(invoiceDate || tranDate).trim(), tranDate: String(tranDate || invoiceDate).trim() } : {}),
      invoiceType: normalizeInvoiceTypeValue(invoiceType),
      lines: resolvedLines
        .filter((l: any) => !isFuelSurchargeItem(l))
        .map((l: any) => {
          const cleanItemDetails = String(l.itemDetails || '').trim();
          return {
            qty: l.qty,
            amount: l.amount,
            itemId: l.itemId,
            itemName: l.itemName,
            rate: l.rate,
            ...(cleanItemDetails ? { itemDetails: cleanItemDetails } : {})
          };
        }),
      adminFeeRows: Array.isArray(adminFeeRows) ? adminFeeRows : []
    };

    console.log('🚀 [API /api/invoices/create] Dispatching NetSuite Payload:', JSON.stringify(netSuitePayload, null, 2));

    const netSuiteRes = await createCustomerInvoiceInNetSuite(netSuitePayload);

    if (!netSuiteRes.success) {
      console.error('[API /api/invoices/create] NetSuite creation failed:', {
        netSuitePayload,
        error: netSuiteRes.error,
        rawResponse: netSuiteRes.rawResponse
      });
      return NextResponse.json(
        {
          success: false,
          error: netSuiteRes.error || 'NetSuite failed to create customer invoice',
          debugPayload: netSuitePayload,
          rawResponse: netSuiteRes.rawResponse
        },
        { status: 400 }
      );
    }

    const { invoiceId, invoiceTranId, lpoInvoiceId, invoiceCustomerId, resolvedCustomerId } = netSuiteRes;
    const resolvedInvoiceDocumentId = String(invoiceTranId || invoiceId).trim();

    // Calculate total invoice amount (excluding fuel surcharge line item, which is added explicitly below if included)
    const linesTotal = nonFuelLines.reduce((acc: number, l: any) => {
      const amt = typeof l.amount === 'number' ? l.amount : parseFloat(String(l.amount || '0'));
      return acc + (isNaN(amt) ? 0 : amt);
    }, 0);

    const adminFeesTotal = (adminFeeRows || []).reduce((acc: number, r: any) => {
      const q = typeof r.qty === 'number' ? r.qty : parseFloat(String(r.qty || '1'));
      const rate = typeof r.rate === 'number' ? r.rate : parseFloat(String(r.rate || '0'));
      return acc + ((isNaN(q) ? 1 : q) * (isNaN(rate) ? 0 : rate));
    }, 0);

    const rawFuelSurchargePercent = typeof fuelSurchargePercent === 'number'
      ? fuelSurchargePercent
      : parseFloat(String(fuelSurchargePercent || '0'));
    const safeFuelSurchargePercent = isNaN(rawFuelSurchargePercent) ? 0 : rawFuelSurchargePercent;

    const fuelSurchargeBase = calculateFuelSurchargeBaseSubtotal(nonFuelLines, adminFeesTotal);
    const rawFuelSurchargeAmount = typeof fuelSurchargeAmount === 'number'
      ? fuelSurchargeAmount
      : parseFloat(String(fuelSurchargeAmount || '0'));
    const safeFuelSurchargeAmount =
      !includeFuelSurcharge || fuelSurchargeBase <= 0
        ? 0
        : fuelSurchargeAmount !== undefined
          ? (isNaN(rawFuelSurchargeAmount) ? 0 : rawFuelSurchargeAmount)
          : calculateFuelSurchargeAmount(fuelSurchargeBase, safeFuelSurchargePercent, true);

    // Calculate GST based on line item setup (10% if gstApplicable is 'Yes', 0% if 'No')
    let linesGst = 0;
    nonFuelLines.forEach((l: any) => {
      const a = typeof l.amount === 'number' ? l.amount : parseFloat(String(l.amount || '0'));
      const amt = isNaN(a) ? 0 : a;
      const isGst = (l.gstApplicable === 'No' || l.gstApplicable === 'no' || l.gstApplicable === false) ? false : true;
      if (isGst) {
        linesGst += amt * 0.10;
      }
    });

    const adminFeeGst = adminFeesTotal * 0.10;
    const fuelSurchargeGst = (includeFuelSurcharge ? safeFuelSurchargeAmount : 0) * 0.10;
    const gstTotalNumber = Number((linesGst + adminFeeGst + fuelSurchargeGst).toFixed(2));
    const subtotalExGstNumber = Number((linesTotal + adminFeesTotal + (includeFuelSurcharge ? safeFuelSurchargeAmount : 0)).toFixed(2));
    const invoiceTotalNumber = Number((subtotalExGstNumber + gstTotalNumber).toFixed(2));

    // Normalize items for Firestore (standard service and extra line items)
    const normalizedItems: any[] = nonFuelLines.map((l: any) => {
      const q = typeof l.qty === 'number' ? l.qty : parseFloat(String(l.qty || '1'));
      const r = typeof l.rate === 'number' ? l.rate : parseFloat(String(l.rate || '0'));
      const a = typeof l.amount === 'number' ? l.amount : parseFloat(String(l.amount || '0'));
      const totalAmt = isNaN(a) ? (isNaN(r) ? 0 : r) * (isNaN(q) ? 1 : q) : a;
      const isGst = (l.gstApplicable === 'No' || l.gstApplicable === 'no' || l.gstApplicable === false) ? false : true;
      return {
        service: l.itemName || l.service || 'Service',
        itemName: l.itemName || l.service || 'Service',
        itemId: String(l.itemId || ''),
        itemCode: String(l.itemCode || l.code || l.itemName || l.service || 'Service'),
        rate: isNaN(r) ? 0 : r,
        qty: isNaN(q) ? 1 : q,
        totalAmount: totalAmt,
        itemDetails: l.itemDetails || '',
        ...(l.frequency ? { frequency: l.frequency } : {}),
        ...(l.rateType === 'monthly' || l.rateType === 'per_service' ? { rateType: l.rateType } : {}),
        gstApplicable: isGst ? 'Yes' : 'No',
        gstAmount: isGst ? Number((totalAmt * 0.10).toFixed(2)) : 0
      };
    });

    // Append Account Administration Fee to line items in Firestore if included
    if (Array.isArray(adminFeeRows) && adminFeeRows.length > 0) {
      const adminFeeService = firestoreServices.find((s: any) =>
        String(s.code || '').toLowerCase().includes('admin') ||
        String(s.name || '').toLowerCase().includes('admin fee') ||
        String(s.netsuiteItemName || '').toLowerCase().includes('admin fee')
      );
      const adminFeeItemId = adminFeeService?.netsuiteItemId || adminFeeService?.id || '8729';

      adminFeeRows.forEach((r: any) => {
        const q = typeof r.qty === 'number' ? r.qty : parseFloat(String(r.qty || '1'));
        const rate = typeof r.rate === 'number' ? r.rate : parseFloat(String(r.rate || '9.00'));
        const qtyNum = isNaN(q) || q < 0 ? 1 : q;
        const rateNum = isNaN(rate) ? 9.00 : rate;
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
          gstAmount: Number((itemAmt * 0.10).toFixed(2))
        });
      });
    }

    // Append Fuel Surcharge to line items in Firestore if included (internal only)
    if (includeFuelSurcharge && safeFuelSurchargeAmount > 0) {
      normalizedItems.push({
        service: 'Fuel Surcharge',
        itemName: 'Fuel Surcharge',
        itemId: 'fuel_surcharge',
        rate: safeFuelSurchargeAmount,
        qty: 1,
        totalAmount: safeFuelSurchargeAmount,
        itemDetails: `${safeFuelSurchargePercent.toFixed(2)}% on invoice subtotal`,
        gstApplicable: 'Yes',
        gstAmount: Number((safeFuelSurchargeAmount * 0.10).toFixed(2))
      });
    }

    const compAddr = companyData.address || companyData.customerAddress || companyData.billingAddress || {};

    const resolvedBillingName = String(
      billingAddress?.companyName ||
      billingAddress?.name ||
      companyData.companyName ||
      'Valued Customer'
    ).trim();

    const resolvedBillingPoBox = String(billingAddress?.poBox || compAddr.poBox || compAddr.box || '').trim();
    const resolvedBillingStreet1 = String(billingAddress?.street1 || billingAddress?.street || compAddr.street1 || compAddr.street || compAddr.address1 || '').trim();
    const resolvedBillingStreet2 = String(billingAddress?.street2 || compAddr.street2 || compAddr.address2 || '').trim();
    const resolvedBillingCity = String(billingAddress?.city || billingAddress?.suburb || compAddr.city || compAddr.suburb || '').trim();
    const resolvedBillingState = String(billingAddress?.state || compAddr.state || '').trim();
    const resolvedBillingPostcode = String(billingAddress?.postcode || billingAddress?.postalCode || compAddr.postcode || compAddr.postalCode || compAddr.zip || '').trim();
    const resolvedAbn = String(companyAbn || billingAddress?.abn || companyData.abn || companyData.custentity_abn || '').trim();

    const frozenBillingAddress = {
      companyName: resolvedBillingName,
      name: resolvedBillingName,
      poBox: resolvedBillingPoBox || null,
      street: resolvedBillingStreet1 || null,
      street1: resolvedBillingStreet1 || null,
      street2: resolvedBillingStreet2 || null,
      suburb: resolvedBillingCity || null,
      city: resolvedBillingCity || null,
      state: resolvedBillingState || null,
      postcode: resolvedBillingPostcode || null,
      postalCode: resolvedBillingPostcode || null,
      abn: resolvedAbn || null,
    };

    const resolvedTerms = String(
      customerInvoiceTerms ||
      terms ||
      companyData.customerInvoiceTerms ||
      companyData.invoiceTerms ||
      'Net 15 Days'
    ).trim();

    let resolvedDueDate = dueDate ? String(dueDate).trim() : '';
    if (!resolvedDueDate) {
      try {
        const effDate = String(invoiceDate || periodEndDate || '').trim();
        let days = 15;
        const lowerTerms = resolvedTerms.toLowerCase();
        if (lowerTerms.includes('receipt') || lowerTerms.includes('immediate') || lowerTerms.includes('cod')) {
          days = 0;
        } else {
          const match = resolvedTerms.match(/\d+/);
          if (match) {
            days = parseInt(match[0], 10);
          }
        }
        if (effDate.includes('/')) {
          const parts = effDate.split('/').map(Number);
          if (parts.length === 3 && parts[0] && parts[1] && parts[2]) {
            const dateObj = new Date(parts[2], parts[1] - 1, parts[0]);
            dateObj.setDate(dateObj.getDate() + days);
            resolvedDueDate = `${dateObj.getDate()}/${dateObj.getMonth() + 1}/${dateObj.getFullYear()}`;
          }
        } else if (effDate) {
          const dateObj = new Date(effDate);
          if (!isNaN(dateObj.getTime())) {
            dateObj.setDate(dateObj.getDate() + days);
            resolvedDueDate = `${dateObj.getDate()}/${dateObj.getMonth() + 1}/${dateObj.getFullYear()}`;
          }
        }
      } catch (err) {
        console.warn('Failed to calculate invoice due date in API:', err);
      }
    }

    const resolvedMaapBankAcctNo = String(
      maapBankAcctNo ||
      companyData.maapBankAcctNo ||
      companyData.maap_bank_acct_no ||
      companyData.maapBankAccountNo ||
      companyData.accountNo ||
      ''
    ).trim();

    const resolvedAuthorName = String(
      requestorUserData?.displayName ||
      requestorUserData?.name ||
      [requestorUserData?.firstName, requestorUserData?.lastName].filter(Boolean).join(' ').trim() ||
      (requestorName && String(requestorName).trim().toLowerCase() !== 'administrator' ? requestorName : '') ||
      requestorUserData?.email ||
      requestorEmail ||
      requestorName ||
      'Administrator'
    ).trim();

    const rawFuelSvcSetting = String(companyData.serviceFuelSurcharge || '').trim().toLowerCase();
    const rawFuelValSetting = companyData.serviceFuelSurchargeValue;
    const isCompanyFixedFuel =
      companyData.fixedFuelSurcharge === true ||
      (companyData.fixedFuelSurcharge !== false &&
        rawFuelValSetting !== undefined &&
        rawFuelValSetting !== null &&
        String(rawFuelValSetting).trim() !== '');

    let resolvedFuelSurchargeStatus: 'applied' | 'missing_website_rate' | 'fixed' | 'exempt' = 'applied';
    if (!includeFuelSurcharge || rawFuelSvcSetting === 'no') {
      resolvedFuelSurchargeStatus = 'exempt';
    } else if (isCompanyFixedFuel || fuelSurchargeSource === 'company') {
      resolvedFuelSurchargeStatus = 'fixed';
    } else if (fuelSurchargeExactMatch === false) {
      resolvedFuelSurchargeStatus = 'missing_website_rate';
    } else if (resolvedBillingMonth) {
      try {
        const rateSnap = await db.collection('surcharge_rates').doc(resolvedBillingMonth).get();
        const rateData = rateSnap.exists ? rateSnap.data() : null;
        if (!rateSnap.exists || rateData?.source === 'fallback') {
          resolvedFuelSurchargeStatus = 'missing_website_rate';
        }
      } catch {
        // Ignore lookup failure; default to applied
      }
    }

    const firestoreInvoiceDoc = {
      id: String(invoiceId),
      documentId: String(invoiceId),
      invoiceDocumentID: resolvedInvoiceDocumentId,
      invoiceInternalID: String(invoiceId),
      invoiceDate: invoiceDate || periodEndDate || new Date().toISOString(),
      billingMonth: resolvedBillingMonth,
      dueDate: resolvedDueDate || null,
      invoiceDueDate: resolvedDueDate || null,
      terms: resolvedTerms,
      customerInvoiceTerms: resolvedTerms,
      maapBankAcctNo: resolvedMaapBankAcctNo || null,
      periodStartDate: String(periodStartDate),
      periodEndDate: String(periodEndDate),
      subtotal: subtotalExGstNumber,
      subtotalExGst: subtotalExGstNumber,
      gstTotal: gstTotalNumber,
      invoiceTotal: invoiceTotalNumber,
      totalIncGst: invoiceTotalNumber,
      invoiceType: normalizeInvoiceTypeValue(invoiceType),
      invoiceStatus: 'Open',
      status: 'Open',
      syncedWithNetSuite: true,
      companyId: String(resolvedCompanyDocId),
      customerId: String(customerId),
      franchiseeId: String(resolvedFranchiseeId),
      franchiseeName: franchiseeName ? String(franchiseeName).trim() : (companyData.franchisee || companyData.franchiseeName || null),
      customerPO: finalPoNumber || null,
      poNumber: finalPoNumber || null,
      location: location ? String(location) : null,
      department: department ? String(department) : null,
      lpoInvoiceId: lpoInvoiceId || null,
      invoiceCustomerId: invoiceCustomerId || null,
      resolvedCustomerId: resolvedCustomerId || null,
      items: normalizedItems,
      billingAddress: frozenBillingAddress,
      companyAddress: frozenBillingAddress,
      companyName: resolvedBillingName,
      customerName: resolvedBillingName,
      abn: resolvedAbn || null,
      companyAbn: resolvedAbn || null,
      adminFeeRows: (adminFeeRows || []).map((r: any) => ({
        qty: Number(r.qty || 1),
        rate: Number(r.rate || 9.0)
      })),
      includeFuelSurcharge: Boolean(includeFuelSurcharge),
      fuelSurchargePercent: safeFuelSurchargePercent,
      fuelSurchargeAmount: safeFuelSurchargeAmount,
      fuelSurchargeStatus: resolvedFuelSurchargeStatus,
      fuelSurchargeRateSource:
        resolvedFuelSurchargeStatus === 'fixed'
          ? 'fixed'
          : resolvedFuelSurchargeStatus === 'missing_website_rate'
            ? 'fallback'
            : resolvedFuelSurchargeStatus === 'exempt'
              ? 'none'
              : 'website',
      ...(fuelSurchargeSourceMonth ? { fuelSurchargeSourceMonth: String(fuelSurchargeSourceMonth) } : {}),
      source: 'prospectplus_app',
      appCreated: true,
      createdByUser: {
        uid: requestorUid || null,
        name: resolvedAuthorName,
        role: requestorRole || 'Admin'
      },
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    // 5. Save Document in invoices subcollection using invoiceId as doc ID
    await companyDocRef.collection('invoices').doc(String(invoiceId)).set(firestoreInvoiceDoc, { merge: true });

    await logInvoiceActivity(db, {
      companyId: resolvedCompanyDocId || companyDocRef.id,
      invoiceId: String(invoiceId),
      type: 'Created',
      source: req.headers.get('x-api-key') ? 'api' : 'app_ui',
      notes: `Created Invoice #${firestoreInvoiceDoc.invoiceDocumentID || invoiceId} — Total $${Number(firestoreInvoiceDoc.invoiceTotal || 0).toFixed(2)} (${Array.isArray(firestoreInvoiceDoc.items) ? firestoreInvoiceDoc.items.length : 0} line items).`,
      author: body.requestorName,
      authorEmail: body.requestorEmail,
      requestorUid: body.requestorUid,
    });

    // 5b. Automatically create linked Franchisee Commission Bill & GL Journal Entries
    let linkedBillData: any = null;
    try {
      const syncResult = await syncFranchiseeBillAndLedgerForInvoice(db, {
        invoiceId: String(invoiceId),
        invoiceData: firestoreInvoiceDoc,
        companyDocRef,
        firestoreServices,
      });
      linkedBillData = syncResult.bill;
    } catch (billErr) {
      console.warn('[Invoice Create API] Could not sync linked franchisee bill:', billErr);
    }

    // 5c. Mark any mobile-captured extras included on this invoice as 'invoiced'
    try {
      await markCapturedExtrasAsInvoiced(db, {
        capturedExtraIds: body.capturedExtraIds,
        items: Array.isArray(body.items) ? body.items : [],
        invoiceId: String(invoiceId),
      });
    } catch (capErr) {
      console.warn('[Invoice Create API] Could not mark captured_extras as invoiced:', capErr);
    }

    // Also mirror the frozen invoice document into leads/{id}/invoices if a matching lead record exists
    if (resolvedCompanyDocId && !companyDocRef.path.startsWith('leads/')) {
      try {
        const mirrorLeadRef = db.collection('leads').doc(resolvedCompanyDocId);
        const mirrorLeadSnap = await mirrorLeadRef.get();
        if (mirrorLeadSnap.exists) {
          await mirrorLeadRef.collection('invoices').doc(String(invoiceId)).set(
            {
              ...firestoreInvoiceDoc,
              ...(linkedBillData
                ? {
                  linkedBillId: linkedBillData.id,
                }
                : {}),
            },
            { merge: true }
          );
        }
      } catch { }
    }

    // 5d. Detect item rate changes, log activity on invoice & company records, and email mailplusit@mailplus.com.au
    try {
      const preUpdateCompanyData = companyDocSnap.exists ? companyDocSnap.data() || {} : {};
      const rateChanges = detectInvoiceRateChanges({
        mode: 'create',
        submittedLines: nonFuelLines,
        companyServices: Array.isArray(preUpdateCompanyData.services) ? preUpdateCompanyData.services : [],
        firestoreServices,
        updateServiceRatesMovingForward: body.updateServiceRatesMovingForward,
      });

      if (rateChanges.length > 0) {
        await notifyAndLogInvoiceRateChanges(db, {
          mode: 'create',
          companyId: resolvedCompanyDocId || companyDocRef.id,
          companyName: resolvedBillingName,
          franchiseeId: String(resolvedFranchiseeId || '').trim() || undefined,
          franchiseeName: franchiseeName
            ? String(franchiseeName).trim()
            : (companyData.franchisee || companyData.franchiseeName || undefined),
          invoiceId: String(invoiceId),
          invoiceDocumentId: resolvedInvoiceDocumentId,
          billingMonth: resolvedBillingMonth,
          periodStartDate: String(periodStartDate),
          periodEndDate: String(periodEndDate),
          rateChanges,
          source: req.headers.get('x-api-key') ? 'api' : 'app_ui',
          authorName: resolvedAuthorName,
          authorEmail: requestorUserData?.email || requestorEmail,
          requestorUid,
          baseUrl: req.nextUrl?.origin,
        });
      }
    } catch (rateNotifyErr) {
      console.warn('[Invoice Create API] Failed to notify/log rate changes:', rateNotifyErr);
    }

    // 6. Update company's services (and any associated lead's services) in Firestore so future invoices default to the selected frequency & rate
    try {
      const primaryData = companyDocSnap.exists ? companyDocSnap.data() || {} : {};
      const nowIso = new Date().toISOString();

      const mergeInvoiceLinesIntoServices = (existingServices: any[]) => {
        let list: any[] = deduplicateCompanyServices(
          Array.isArray(existingServices) ? [...existingServices] : [],
          firestoreServices
        );

        nonFuelLines.forEach((l: any) => {
          if (l.isHistoricalSegment === true || l.updateRateMovingForward === false) {
            return;
          }
          const catMatch = resolveServiceCatalogItem(
            l.itemCode || l.code || l.itemName || l.service || l.itemId,
            firestoreServices
          );
          if (l.itemType === 'extra' || catMatch?.itemType === 'extra') {
            return;
          }

          const identity = resolveCanonicalServiceIdentity(l, firestoreServices);
          const canonicalCode =
            identity.code || String(l.itemCode || l.code || l.itemName || l.service || '').trim();
          const freqRaw = l.frequency;
          const rateNum = typeof l.rate === 'number' ? l.rate : parseFloat(String(l.rate || '0'));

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

          const existingIdx = list.findIndex(s => areSameServiceItem(s, l, firestoreServices));
          const shouldUpdateRate =
            l.updateRateMovingForward !== false && body.updateServiceRatesMovingForward !== false;
          const resolvedRateType =
            l.rateType === 'monthly' || l.rateType === 'per_service' ? l.rateType : undefined;

          if (existingIdx >= 0) {
            list[existingIdx] = {
              ...list[existingIdx],
              name: canonicalCode || list[existingIdx].name,
              frequency: freqValue !== undefined ? freqValue : list[existingIdx].frequency,
              rate: shouldUpdateRate && !isNaN(rateNum) && rateNum > 0 ? rateNum : list[existingIdx].rate,
              ...(shouldUpdateRate && resolvedRateType ? { rateType: resolvedRateType } : {}),
            };
          } else {
            list.push({
              name: canonicalCode,
              frequency: freqValue || ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
              rate: shouldUpdateRate && !isNaN(rateNum) && rateNum > 0 ? rateNum : 0,
              ...(shouldUpdateRate && resolvedRateType ? { rateType: resolvedRateType } : {}),
              startDate: nowIso.split('T')[0]
            });
          }
        });

        return deduplicateCompanyServices(list, firestoreServices);
      };

      const companySnapsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
      const leadSnapsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();

      if (companyDocSnap.exists) {
        if (companyDocRef.path.startsWith('companies/')) {
          companySnapsMap.set(companyDocSnap.id, companyDocSnap);
        } else if (companyDocRef.path.startsWith('leads/')) {
          leadSnapsMap.set(companyDocSnap.id, companyDocSnap);
        }
      }

      const candidateDirectIds = Array.from(
        new Set(
          [
            resolvedCompanyDocId,
            companyId,
            primaryData.id,
            primaryData.leadId,
            primaryData.originalLeadId,
            primaryData.companyId
          ]
            .map(v => String(v || '').trim())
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
        ...Array.from(companySnapsMap.values()).map(s => s.data() || {}),
        ...Array.from(leadSnapsMap.values()).map(s => s.data() || {})
      ];

      const prospectPlusIds = Array.from(
        new Set(allKnownData.map(d => String(d.prospectPlusId || '').trim()).filter(Boolean))
      );
      const internalIds = Array.from(
        new Set(
          [
            ...allKnownData.flatMap(d => [d.internalid, d.internalId, d.netsuiteId]),
            resolvedCompanyDocId,
            companyId,
            customerId
          ]
            .map(v => String(v || '').trim())
            .filter(Boolean)
        )
      );
      const entityIds = Array.from(
        new Set(
          [
            ...allKnownData.flatMap(d => [d.customerEntityId, d.entityId]),
            customerId
          ]
            .map(v => String(v || '').trim())
            .filter(Boolean)
        )
      );
      const salesRecordIds = Array.from(
        new Set(allKnownData.map(d => String(d.salesRecordInternalId || '').trim()).filter(Boolean))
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
              updatedAt: nowIso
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
              updatedAt: nowIso
            },
            { merge: true }
          );
        }
      }
    } catch (svcUpdateErr) {
      console.warn('[Invoice Create API] Failed to update customer services array:', svcUpdateErr);
    }

    // 7. Log activity audit record on company profile (and mirror to counterpart lead/company doc if present)
    try {
      const poDesc = finalPoNumber ? ` (PO: ${finalPoNumber})` : '';
      const activityPayload = {
        type: 'Update',
        notes: `Created NetSuite Invoice #${invoiceId}${poDesc} for billing period ${periodStartDate} - ${periodEndDate}. Total: $${invoiceTotalNumber.toFixed(2)} (${normalizedItems.length} line item${normalizedItems.length === 1 ? '' : 's'}).`,
        author: resolvedAuthorName,
        ...(requestorUid ? { authorUid: requestorUid } : {}),
        date: new Date().toISOString(),
        isAutomated: false,
        source: 'manual_invoice_creation',
        invoiceId: String(invoiceId),
      };

      const targetActivityRefs = new Map<string, FirebaseFirestore.DocumentReference>();
      targetActivityRefs.set(companyDocRef.path, companyDocRef);

      if (resolvedCompanyDocId) {
        if (!companyDocRef.path.startsWith('leads/')) {
          const mirrorLeadRef = db.collection('leads').doc(resolvedCompanyDocId);
          const mirrorLeadSnap = await mirrorLeadRef.get().catch(() => null);
          if (mirrorLeadSnap?.exists) {
            targetActivityRefs.set(mirrorLeadRef.path, mirrorLeadRef);
          }
        } else {
          const mirrorCompRef = db.collection('companies').doc(resolvedCompanyDocId);
          const mirrorCompSnap = await mirrorCompRef.get().catch(() => null);
          if (mirrorCompSnap?.exists) {
            targetActivityRefs.set(mirrorCompRef.path, mirrorCompRef);
          }
        }
      }

      await Promise.all(
        Array.from(targetActivityRefs.values()).map((ref) =>
          ref.collection('activity').add(activityPayload).catch((err) => {
            console.warn(`[Invoice Create API] Could not record activity entry on ${ref.path}:`, err);
          })
        )
      );
    } catch (actErr) {
      console.warn('[Invoice Create API] Could not record activity entry:', actErr);
    }

    return NextResponse.json({
      success: true,
      invoiceCreated: true,
      invoiceId: String(invoiceId),
      invoiceTranId: invoiceTranId || null,
      invoiceDocumentID: resolvedInvoiceDocumentId,
      lpoInvoiceId,
      invoiceCustomerId,
      resolvedCustomerId,
      companyId: resolvedCompanyDocId,
      linkedBill: linkedBillData
    });

  } catch (err: any) {
    console.error('[Invoice Create API Error]:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'An unexpected server error occurred' },
      { status: 500 }
    );
  }
}
