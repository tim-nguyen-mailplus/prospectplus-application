import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';
import { evaluateInvoiceUnpaid } from '@/lib/debt-management-server';
import { batchResolveVerifiedMultiCustomerInfo } from '@/lib/multi-customer-server';
import type { MultiCustomerRole } from '@/lib/accounts-enquiry-types';

export const dynamic = 'force-dynamic';

export interface CustomerSearchResultItem {
  id: string;
  collection: 'companies' | 'leads';
  companyName: string;
  franchisee: string;
  netsuiteId?: string;
  contactName?: string;
  customerServiceEmail?: string;
  customerPhone?: string;
  monthlySpend?: number;
  serviceFuelSurchargeValue?: number;
  matchedInvoiceNumber?: string;
  matchedInvoicePaid?: boolean;
  matchedInvoiceStatusLabel?: string;
  isMultiCustomer?: boolean;
  multiCustomerRole?: MultiCustomerRole;
  parentCompanyId?: string;
  parentCompanyName?: string;
  accountType?: string;
}

function mapDocToResult(
  id: string,
  collection: 'companies' | 'leads',
  data: Record<string, any>,
  matchedInvoiceMeta?: {
    invoiceNo: string;
    paid: boolean;
    statusLabel: string;
  }
): CustomerSearchResultItem {
  const primaryContact = Array.isArray(data.contacts) ? data.contacts[0] : undefined;
  return {
    id,
    collection,
    companyName: data.companyName || data.name || 'Unnamed Customer',
    franchisee: data.franchisee || data.franchiseeName || 'Unassigned',
    netsuiteId:
      data.customerEntityId ||
      data.entityId ||
      data.netsuiteId ||
      data.accountNumber ||
      undefined,
    contactName:
      data.contactName ||
      primaryContact?.name ||
      undefined,
    customerServiceEmail:
      data.customerServiceEmail ||
      data.billingEmail ||
      data.email ||
      primaryContact?.email ||
      undefined,
    customerPhone:
      data.customerPhone ||
      data.phone ||
      primaryContact?.phone ||
      undefined,
    monthlySpend:
      Number(data.monthlySpend ?? data.mrr ?? data.avgMonthlySpend ?? 0) || undefined,
    serviceFuelSurchargeValue:
      data.serviceFuelSurchargeValue !== undefined && data.serviceFuelSurchargeValue !== null
        ? Number(data.serviceFuelSurchargeValue)
        : undefined,
    ...(data.accountType ? { accountType: String(data.accountType) } : {}),
    ...(matchedInvoiceMeta
      ? {
        matchedInvoiceNumber: matchedInvoiceMeta.invoiceNo,
        matchedInvoicePaid: matchedInvoiceMeta.paid,
        matchedInvoiceStatusLabel: matchedInvoiceMeta.statusLabel,
      }
      : {}),
  };
}

export async function GET(req: NextRequest) {
  try {
    const qRaw = req.nextUrl.searchParams.get('q')?.trim() || '';
    if (qRaw.length < 2) {
      return NextResponse.json({ success: true, results: [] });
    }

    const qLower = qRaw.toLowerCase();
    const qUpper = qRaw.toUpperCase();
    const resultsMap = new Map<string, CustomerSearchResultItem>();

    // 1. Search by Invoice Number via collectionGroup('invoices')
    const invoiceCandidates = Array.from(
      new Set([qRaw, qUpper, qRaw.replace(/^#/, ''), qUpper.replace(/^#/, '')])
    );

    const invoiceQueries: Promise<FirebaseFirestore.QuerySnapshot | null>[] = [];
    for (const candidate of invoiceCandidates) {
      invoiceQueries.push(
        adminDb
          .collectionGroup('invoices')
          .where('invoiceDocumentID', '==', candidate)
          .limit(5)
          .get()
          .catch(() => null),
        adminDb
          .collectionGroup('invoices')
          .where('documentId', '==', candidate)
          .limit(5)
          .get()
          .catch(() => null),
        adminDb
          .collectionGroup('invoices')
          .where('tranId', '==', candidate)
          .limit(5)
          .get()
          .catch(() => null)
      );
    }
    // Prefix search on invoiceDocumentID for partial invoice numbers (e.g. INV1349)
    if (qUpper.length >= 4) {
      invoiceQueries.push(
        adminDb
          .collectionGroup('invoices')
          .where('invoiceDocumentID', '>=', qUpper)
          .where('invoiceDocumentID', '<=', `${qUpper}\uf8ff`)
          .limit(8)
          .get()
          .catch(() => null)
      );
    }

    // 2. Search Companies & Leads by name prefix + NetSuite ID
    const titleCaseQ =
      qRaw.charAt(0).toUpperCase() + qRaw.slice(1);
    const wordTitleCaseQ = qRaw.replace(/\b\w/g, (c) => c.toUpperCase());
    const companyNamePrefixes = Array.from(new Set([qRaw, titleCaseQ, wordTitleCaseQ, qUpper]));

    const entityQueries: Promise<{
      collection: 'companies' | 'leads';
      snap: FirebaseFirestore.QuerySnapshot | null;
    }>[] = [];

    for (const col of ['companies', 'leads'] as const) {
      for (const prefix of companyNamePrefixes) {
        entityQueries.push(
          adminDb
            .collection(col)
            .where('companyName', '>=', prefix)
            .where('companyName', '<=', `${prefix}\uf8ff`)
            .limit(8)
            .get()
            .then((snap) => ({ collection: col, snap }))
            .catch(() => ({ collection: col, snap: null }))
        );
      }
      entityQueries.push(
        adminDb
          .collection(col)
          .where('companyNameLower', '>=', qLower)
          .where('companyNameLower', '<=', `${qLower}\uf8ff`)
          .limit(8)
          .get()
          .then((snap) => ({ collection: col, snap }))
          .catch(() => ({ collection: col, snap: null })),
        adminDb
          .collection(col)
          .where('customerEntityId', '==', qUpper)
          .limit(5)
          .get()
          .then((snap) => ({ collection: col, snap }))
          .catch(() => ({ collection: col, snap: null })),
        adminDb
          .collection(col)
          .where('entityId', '==', qUpper)
          .limit(5)
          .get()
          .then((snap) => ({ collection: col, snap }))
          .catch(() => ({ collection: col, snap: null }))
      );
    }

    const [invoiceSnaps, entitySnaps] = await Promise.all([
      Promise.all(invoiceQueries),
      Promise.all(entityQueries),
    ]);

    // Resolve matched invoices -> parent company/lead
    const invoiceParentsToFetch: Array<{
      ref: FirebaseFirestore.DocumentReference;
      col: 'companies' | 'leads';
      invoiceNo: string;
      paid: boolean;
      statusLabel: string;
    }> = [];

    for (const snap of invoiceSnaps) {
      if (!snap || snap.empty) continue;
      for (const invDoc of snap.docs) {
        const parentRef = invDoc.ref.parent.parent;
        if (!parentRef) continue;
        const parentCol = parentRef.parent.id === 'leads' ? 'leads' : 'companies';
        const invData = invDoc.data() || {};
        const invNo =
          invData.invoiceDocumentID ||
          invData.documentId ||
          invData.tranId ||
          invDoc.id;
        const evalRes = evaluateInvoiceUnpaid(invData);
        const rawStatus = String(invData.status || invData.invoiceStatus || '').toLowerCase();
        const isPaid =
          !evalRes.unpaid &&
          (rawStatus.includes('paid') ||
            rawStatus === 'settled' ||
            invData.isPaid === true ||
            invData.isPaid === 'yes' ||
            invData.isPaid === 'Yes' ||
            invData.accountingPaid === true ||
            Boolean(invData.paidAt || invData.paidDate) ||
            (evalRes.total > 0 && evalRes.balance <= 0.01));
        invoiceParentsToFetch.push({
          ref: parentRef,
          col: parentCol,
          invoiceNo: String(invNo),
          paid: isPaid,
          statusLabel: isPaid ? 'Paid' : evalRes.status || 'Open',
        });
      }
    }

    if (invoiceParentsToFetch.length > 0) {
      const parentDocs = await Promise.all(
        invoiceParentsToFetch.map((p) => p.ref.get().catch(() => null))
      );
      parentDocs.forEach((docSnap, idx) => {
        if (!docSnap || !docSnap.exists) return;
        const meta = invoiceParentsToFetch[idx];
        const key = `${meta.col}:${docSnap.id}`;
        if (!resultsMap.has(key)) {
          resultsMap.set(
            key,
            mapDocToResult(docSnap.id, meta.col, docSnap.data() || {}, {
              invoiceNo: meta.invoiceNo,
              paid: meta.paid,
              statusLabel: meta.statusLabel,
            })
          );
        }
      });
    }

    // Add direct company/lead matches
    for (const { collection, snap } of entitySnaps) {
      if (!snap || snap.empty) continue;
      for (const docSnap of snap.docs) {
        const key = `${collection}:${docSnap.id}`;
        if (!resultsMap.has(key)) {
          resultsMap.set(
            key,
            mapDocToResult(docSnap.id, collection, docSnap.data() || {})
          );
        }
      }
    }

    // 3. Case-insensitive substring fallback on companies (and leads) if indexed queries found < 8 matches
    if (resultsMap.size < 8) {
      const normalizedQ = qLower.replace(/[-_\s]+/g, ' ').trim();
      const selectFields = [
        'companyName',
        'name',
        'franchisee',
        'franchiseeName',
        'customerEntityId',
        'entityId',
        'netsuiteId',
        'accountNumber',
        'contactName',
        'customerServiceEmail',
        'billingEmail',
        'email',
        'customerPhone',
        'phone',
        'monthlySpend',
        'mrr',
        'avgMonthlySpend',
        'serviceFuelSurchargeValue',
        'accountType',
        'isMultiSiteParent',
        'isParentLead',
        'isParent',
        'isMultisite',
        'isMultiSite',
        'isCorporateAccount',
        'leadType',
        'bucket',
        'leadBucket',
        'campaign',
        'parentLeadId',
        'parentCompanyId',
        'parentProspectPlusId',
        'parentCompanyName',
        'multiSiteLocations',
      ];

      for (const col of ['companies', 'leads'] as const) {
        if (resultsMap.size >= 12) break;
        const fallbackSnap = await adminDb
          .collection(col)
          .select(...selectFields)
          .get()
          .catch(() => null);

        if (!fallbackSnap || fallbackSnap.empty) continue;

        for (const docSnap of fallbackSnap.docs) {
          if (resultsMap.size >= 12) break;
          const key = `${col}:${docSnap.id}`;
          if (resultsMap.has(key)) continue;

          const d = docSnap.data() || {};
          const rawName = String(d.companyName || d.name || '');
          const nameLower = rawName.toLowerCase();
          const nameNorm = nameLower.replace(/[-_\s]+/g, ' ').trim();
          const nsId = String(
            d.customerEntityId || d.entityId || d.netsuiteId || d.accountNumber || ''
          ).toLowerCase();

          if (
            nameLower.includes(qLower) ||
            (normalizedQ.length >= 2 && nameNorm.includes(normalizedQ)) ||
            (nsId && nsId.includes(qLower))
          ) {
            resultsMap.set(key, mapDocToResult(docSnap.id, col, d));
          }
        }
      }
    }

    const results = Array.from(resultsMap.values()).slice(0, 12);
    const verifiedMultiMap = await batchResolveVerifiedMultiCustomerInfo(
      results.map((r) => r.id)
    ).catch(() => new Map());

    const enrichedResults = results.map((r) => {
      const info = verifiedMultiMap.get(r.id);
      if (!info?.isMultiCustomer) return r;
      return {
        ...r,
        isMultiCustomer: true,
        multiCustomerRole: info.role,
        ...(info.parentCompanyId ? { parentCompanyId: info.parentCompanyId } : {}),
        ...(info.parentCompanyName ? { parentCompanyName: info.parentCompanyName } : {}),
      };
    });

    return NextResponse.json({ success: true, results: enrichedResults });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/customer-search] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Search failed', results: [] },
      { status: 500 }
    );
  }
}
