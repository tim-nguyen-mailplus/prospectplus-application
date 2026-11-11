import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  computeFinancialReport,
  FilterOptions,
  normalizeState,
  resolveCustomerPartnerChannel,
  RawInvoiceData,
  RawFranchiseeBillData,
} from '@/lib/financial-reporting-helper';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const month = (searchParams.get('month') || 'all').trim();
    const rawState = searchParams.getAll('state').length > 1
      ? searchParams.getAll('state')
      : (searchParams.get('state') || searchParams.get('states') || 'all').trim();
    const rawFranchisee = searchParams.getAll('franchiseeId').length > 1
      ? searchParams.getAll('franchiseeId')
      : (searchParams.get('franchiseeId') || searchParams.get('franchisees') || searchParams.get('franchisee') || 'all').trim();
    const invoiceType = (searchParams.get('invoiceType') || 'all').trim();
    const status = (searchParams.get('status') || 'all').trim();
    const partnerChannel = (searchParams.get('partnerChannel') || 'all').trim();
    const customerId = (searchParams.get('customerId') || 'all').trim();
    const comparisonMode = ((searchParams.get('comparisonMode') || searchParams.get('compare') || 'mom').trim() as any);

    const filters: FilterOptions = {
      month,
      state: rawState,
      franchiseeId: rawFranchisee,
      customerId,
      invoiceType,
      status,
      partnerChannel,
      comparisonMode,
    };

    // Helper to calculate prior offset month string (YYYY-MM)
    function getOffsetMonth(m: string, offsetMonths: number): string {
      const [yearStr, monthStr] = m.split('-');
      const d = new Date(parseInt(yearStr, 10), parseInt(monthStr, 10) - 1 + offsetMonths, 1);
      const y = d.getFullYear();
      const mon = String(d.getMonth() + 1).padStart(2, '0');
      return `${y}-${mon}`;
    }

    const invoiceFields = [
      'invoiceDate',
      'rawInvoiceDate',
      'invoiceTotal',
      'subtotalExGst',
      'subtotal',
      'totalIncGst',
      'gst',
      'gstTotal',
      'status',
      'invoiceStatus',
      'invoiceType',
      'type',
      'customerId',
      'companyId',
      'customerName',
      'companyName',
      'franchiseeId',
      'franchiseeName',
      'state',
      'billingAddress',
      'companyAddress',
      'linkedBillId',
      'linkedBillSubtotalExGst',
      'linkedBillTotalIncGst',
      'franchisorRetainedExGst',
      'partnerChannel',
      'customerChannel',
      'channel',
      'items',
      'createdAt',
    ];

    // Build targeted invoice queries based on requested month and comparison baseline
    const invoicePromises: Promise<FirebaseFirestore.QuerySnapshot | null>[] = [];

    if (month && month !== 'all' && /^\d{4}-\d{2}$/.test(month)) {
      // 1. Fetch target month invoices
      invoicePromises.push(
        db.collectionGroup('invoices')
          .where('invoiceDate', '>=', `${month}-01`)
          .where('invoiceDate', '<=', `${month}-31`)
          .select(...invoiceFields)
          .get()
          .catch((err) => {
            console.warn(`Target month query for ${month} failed:`, err);
            return null;
          })
      );

      // 2. Fetch baseline comparison month if requested
      let baselineMonth = '';
      if (comparisonMode === 'mom') {
        baselineMonth = getOffsetMonth(month, -1);
      } else if (comparisonMode === 'qoq') {
        baselineMonth = getOffsetMonth(month, -3);
      } else if (comparisonMode === 'yoy') {
        baselineMonth = getOffsetMonth(month, -12);
      }

      if (baselineMonth && baselineMonth !== month) {
        invoicePromises.push(
          db.collectionGroup('invoices')
            .where('invoiceDate', '>=', `${baselineMonth}-01`)
            .where('invoiceDate', '<=', `${baselineMonth}-31`)
            .select(...invoiceFields)
            .get()
            .catch((err) => {
              console.warn(`Baseline month query for ${baselineMonth} failed:`, err);
              return null;
            })
        );
      }
    } else {
      // For "all" or general queries, query the most recent 6 billing months in parallel
      const rollingMonths = ['2026-11', '2026-10', '2026-09', '2026-08', '2026-07', '2026-06'];
      for (const m of rollingMonths) {
        invoicePromises.push(
          db.collectionGroup('invoices')
            .where('invoiceDate', '>=', `${m}-01`)
            .where('invoiceDate', '<=', `${m}-31`)
            .select(...invoiceFields)
            .get()
            .catch((err) => {
              console.warn(`Rolling month query for ${m} failed:`, err);
              return null;
            })
        );
      }
    }

    // 1. Fetch companies, franchisees, franchisee bills, and invoices in parallel
    const [compSnap, franSnap, billsSnap, ...invoiceSnaps] = await Promise.all([
      db.collection('companies')
        .select(
          'companyName',
          'name',
          'company',
          'status',
          'stage',
          'franchiseeId',
          'franchisee_id',
          'franchiseeName',
          'franchisee',
          'assignedFranchisee',
          'state',
          'partnerProgram',
          'partnerChannel',
          'customerChannel',
          'isCustomer',
          'billingAddress',
          'address',
          'commissionRate',
          'internalid',
          'internalId',
          'customerEntityId',
          'entityId'
        )
        .get()
        .catch(() => null),
      db.collection('franchisees').get().catch(() => null),
      db.collection('franchisee_bills').get().catch(() => null),
      ...invoicePromises,
    ]);

    // 2. Build Franchisees Master Lookup Map & State Map
    const franchiseesMap = new Map<string, any>();
    const franchiseeStateMap = new Map<string, string>();

    if (franSnap) {
      for (const doc of franSnap.docs) {
        const fData = doc.data() || {};
        let territoryState = '';
        if (Array.isArray(fData.territoryJson) && fData.territoryJson.length > 0) {
          territoryState = normalizeState(fData.territoryJson[0].state);
        } else if (typeof fData.territoryRaw === 'string') {
          territoryState = normalizeState(fData.territoryRaw);
        } else if (fData.state) {
          territoryState = normalizeState(fData.state);
        }

        const rawRate = Number(fData.commissionRate || 70);
        const commissionRate = rawRate > 1 ? rawRate : rawRate * 100;

        const fObj = {
          id: doc.id,
          ...fData,
          docId: doc.id,
          name: fData.name || doc.id,
          state: territoryState || 'NSW',
          commissionRate,
        };

        franchiseesMap.set(doc.id.toLowerCase(), fObj);
        if (fData.internalId) franchiseesMap.set(String(fData.internalId).trim().toLowerCase(), fObj);
        if (fData.id) franchiseesMap.set(String(fData.id).trim().toLowerCase(), fObj);
        if (fData.prospectPlusId) franchiseesMap.set(String(fData.prospectPlusId).trim().toLowerCase(), fObj);
        if (fData.name) {
          franchiseesMap.set(String(fData.name).trim().toLowerCase(), fObj);
          const clean = String(fData.name).replace(/^mailplus\s+/i, '').trim().toLowerCase();
          if (clean) franchiseesMap.set(clean, fObj);
        }

        if (fObj.state) {
          franchiseeStateMap.set(doc.id, fObj.state);
          if (fData.name) franchiseeStateMap.set(String(fData.name).trim().toLowerCase(), fObj.state);
        }
      }
    }

    // 3. Build Companies Master Lookup Map
    const companiesMap = new Map<string, any>();
    const activeCompanyIds: string[] = [];

    if (compSnap) {
      for (const cDoc of compSnap.docs) {
        const cData = cDoc.data() || {};
        const cObj = { id: cDoc.id, ...cData };
        companiesMap.set(cDoc.id, cObj);
        if (cData.internalid) companiesMap.set(String(cData.internalid).trim(), cObj);
        if (cData.internalId) companiesMap.set(String(cData.internalId).trim(), cObj);
        if (cData.customerEntityId) companiesMap.set(String(cData.customerEntityId).trim(), cObj);
        if (cData.entityId) companiesMap.set(String(cData.entityId).trim(), cObj);
        if (cData.companyName) companiesMap.set(String(cData.companyName).trim().toLowerCase(), cObj);

        // Track active companies that may contain subcollection invoices
        if (
          cData.hasInvoiceTemplate ||
          cData.lastInvoiceDate ||
          cData.invoiceTotal ||
          cData.totalInvoices ||
          cData.franchiseeId ||
          cData.franchisee_id
        ) {
          activeCompanyIds.push(cDoc.id);
        }
      }
    }

    // 4. Deduplicate all invoice documents by path across all fetched snapshots
    const invoiceDocsByPath = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const snap of invoiceSnaps) {
      if (snap && !snap.empty) {
        for (const d of snap.docs) {
          invoiceDocsByPath.set(d.ref.path, d);
        }
      }
    }

    // 5. Process Franchisee Bills
    const rawBills: RawFranchiseeBillData[] = [];
    if (billsSnap) {
      for (const doc of billsSnap.docs) {
        const data = doc.data() as any;
        if (data && data.status !== 'Voided') {
          rawBills.push({
            id: doc.id,
            ...data,
          });
        }
      }
    }

    // 6. Process Invoices linking Parent Company and Servicing Franchisee
    const rawInvoices: RawInvoiceData[] = [];
    for (const doc of invoiceDocsByPath.values()) {
      if (doc.ref.path.startsWith('leads/')) continue;
      const data = doc.data() as any;
      if (!data) continue;

      // Resolve parent company ID from doc path: companies/{companyId}/invoices/{invoiceId}
      const pathParts = doc.ref.path.split('/');
      let parentCompanyId = '';
      const compIdx = pathParts.indexOf('companies');
      if (compIdx !== -1 && pathParts.length > compIdx + 1) {
        parentCompanyId = pathParts[compIdx + 1];
      }
      if (!parentCompanyId) {
        parentCompanyId = String(data.companyId || data.customerId || doc.ref.parent?.parent?.id || '').trim();
      }

      // Look up parent company in companies collection
      const comp =
        companiesMap.get(parentCompanyId) ||
        companiesMap.get(String(data.customerId || '').trim()) ||
        companiesMap.get(String(data.companyId || '').trim()) ||
        (data.companyName ? companiesMap.get(String(data.companyName).trim().toLowerCase()) : null) ||
        {};

      // Resolve linked Franchisee ID from company
      const rawFranId = String(
        comp.franchiseeId ||
        comp.franchisee_id ||
        comp.franchiseeInternalId ||
        comp.franchisee ||
        data.franchiseeId ||
        ''
      ).trim();

      const rawFranName = String(
        comp.franchiseeName ||
        (typeof comp.franchisee === 'string' && isNaN(Number(comp.franchisee)) ? comp.franchisee : '') ||
        comp.assignedFranchisee ||
        data.franchiseeName ||
        ''
      ).trim();

      // Look up in franchisees master collection using the linked ID or name
      let matchedFran: any = null;
      if (rawFranId) {
        matchedFran = franchiseesMap.get(rawFranId.toLowerCase()) || null;
        if (!matchedFran) {
          const clean = rawFranId.replace(/^mailplus\s+/i, '').trim().toLowerCase();
          matchedFran = franchiseesMap.get(clean) || null;
        }
      }
      if (!matchedFran && rawFranName) {
        matchedFran = franchiseesMap.get(rawFranName.toLowerCase()) || null;
        if (!matchedFran) {
          const clean = rawFranName.replace(/^mailplus\s+/i, '').trim().toLowerCase();
          matchedFran = franchiseesMap.get(clean) || null;
        }
      }

      // Final resolved Franchisee Name and ID
      let finalFranName = 'MailPlus National';
      if (matchedFran?.name) {
        finalFranName = matchedFran.name;
      } else if (rawFranName && !rawFranName.toUpperCase().includes('UNASSIGNED')) {
        finalFranName = rawFranName.startsWith('MailPlus') ? rawFranName : `MailPlus ${rawFranName}`;
      } else if (rawFranId) {
        finalFranName = `Franchisee #${rawFranId}`;
      }

      const finalFranId = matchedFran?.id || matchedFran?.internalId || rawFranId || 'unassigned';

      // Resolve State from franchisee territory first, then customer billing address
      let resolvedState = '';
      if (matchedFran?.state) {
        resolvedState = matchedFran.state;
      } else if (matchedFran?.territoryJson && Array.isArray(matchedFran.territoryJson) && matchedFran.territoryJson.length > 0) {
        resolvedState = matchedFran.territoryJson[0].state;
      } else if (matchedFran?.territoryRaw) {
        resolvedState = matchedFran.territoryRaw;
      }
      if (!resolvedState) {
        resolvedState =
          comp.state ||
          comp.billingAddress?.state ||
          comp.address?.state ||
          data.billingAddress?.state ||
          data.companyAddress?.state ||
          data.state ||
          '';
      }
      const finalState = normalizeState(resolvedState);

      // Resolve Customer / Company Name
      const finalCustomerName =
        comp.companyName ||
        comp.name ||
        comp.company ||
        data.companyName ||
        data.customerName ||
        data.billingAddress?.companyName ||
        (parentCompanyId ? `Customer #${parentCompanyId}` : 'Valued Customer');

      // Franchisee commission rate
      const commRate = matchedFran?.commissionRate || comp.commissionRate || 70;

      // Resolve Partner Program / Customer Channel (Secure Cash, NeoPost, Iron Mountain, Standard)
      const partnerChannel = resolveCustomerPartnerChannel(comp, data);

      rawInvoices.push({
        id: doc.id,
        documentId: data.documentId || data.invoiceDocumentID || doc.id,
        invoiceDate: data.invoiceDate || data.rawInvoiceDate || data.createdAt || '',
        invoiceTotal: data.invoiceTotal,
        invoiceType: data.invoiceType || data.type,
        invoiceStatus: data.invoiceStatus || data.status,
        status: data.status,
        customerId: parentCompanyId || data.customerId || '',
        companyId: parentCompanyId || data.companyId || '',
        customerName: finalCustomerName,
        companyName: finalCustomerName,
        franchiseeId: finalFranId,
        franchiseeName: finalFranName,
        billingAddress: data.billingAddress,
        companyAddress: data.companyAddress,
        state: finalState,
        linkedBillId: data.linkedBillId,
        linkedBillSubtotalExGst: data.linkedBillSubtotalExGst,
        linkedBillTotalIncGst: data.linkedBillTotalIncGst,
        franchisorRetainedExGst: data.franchisorRetainedExGst,
        commissionRate: commRate,
        partnerChannel,
        items: data.items,
      });
    }

    // 7. Compute complete reporting payload
    const report = computeFinancialReport(
      rawInvoices,
      rawBills,
      franchiseeStateMap,
      filters
    );

    return NextResponse.json({
      success: true,
      data: report,
    });
  } catch (error: any) {
    console.error('Error generating financial report:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to generate financial report',
      },
      { status: 500 }
    );
  }
}
