import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';
import { listAccountsEnquiries } from '@/lib/accounts-enquiry-server';
import { isOpenEnquiry, resolveMultiCustomerInfo } from '@/lib/accounts-enquiry-helper';

export const dynamic = 'force-dynamic';

async function findCustomerDoc(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
}): Promise<{ id: string; collection: 'companies' | 'leads'; data: Record<string, any> } | null> {
  if (input.leadId) {
    const compSnap = await adminDb.collection('companies').doc(input.leadId).get().catch(() => null);
    if (compSnap?.exists) {
      return { id: compSnap.id, collection: 'companies', data: compSnap.data() || {} };
    }
    const leadSnap = await adminDb.collection('leads').doc(input.leadId).get().catch(() => null);
    if (leadSnap?.exists) {
      return { id: leadSnap.id, collection: 'leads', data: leadSnap.data() || {} };
    }
  }

  if (input.netsuiteId) {
    for (const col of ['companies', 'leads'] as const) {
      for (const field of ['customerEntityId', 'entityId', 'netsuiteId'] as const) {
        const snap = await adminDb
          .collection(col)
          .where(field, '==', input.netsuiteId)
          .limit(1)
          .get()
          .catch(() => null);
        if (snap && !snap.empty) {
          const doc = snap.docs[0];
          return { id: doc.id, collection: col, data: doc.data() || {} };
        }
      }
    }
  }

  if (input.companyName) {
    for (const col of ['companies', 'leads'] as const) {
      const snap = await adminDb
        .collection(col)
        .where('companyName', '==', input.companyName)
        .limit(1)
        .get()
        .catch(() => null);
      if (snap && !snap.empty) {
        const doc = snap.docs[0];
        return { id: doc.id, collection: col, data: doc.data() || {} };
      }
    }
  }

  return null;
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const leadId = searchParams.get('leadId')?.trim() || '';
    const netsuiteId = searchParams.get('netsuiteId')?.trim() || '';
    const companyName = searchParams.get('companyName')?.trim() || '';

    if (!leadId && !netsuiteId && companyName.length < 2) {
      return NextResponse.json({
        success: true,
        isMultiCustomer: false,
        childCount: 0,
        openEnquiries: [],
      });
    }

    const [customerDoc, allEnquiries] = await Promise.all([
      findCustomerDoc({ leadId: leadId || undefined, netsuiteId: netsuiteId || undefined, companyName: companyName || undefined }),
      listAccountsEnquiries(),
    ]);

    let childCount = 0;
    let resolvedParentName: string | undefined;

    if (customerDoc) {
      const [compChildren1, compChildren2, leadChildren1, leadChildren2] = await Promise.all([
        adminDb.collection('companies').where('parentCompanyId', '==', customerDoc.id).select().get().catch(() => null),
        adminDb.collection('companies').where('parentLeadId', '==', customerDoc.id).select().get().catch(() => null),
        adminDb.collection('leads').where('parentCompanyId', '==', customerDoc.id).select().get().catch(() => null),
        adminDb.collection('leads').where('parentLeadId', '==', customerDoc.id).select().get().catch(() => null),
      ]);

      const childIds = new Set<string>();
      for (const snap of [compChildren1, compChildren2, leadChildren1, leadChildren2]) {
        if (snap && !snap.empty) {
          snap.docs.forEach((d) => {
            if (d.id !== customerDoc.id) childIds.add(d.id);
          });
        }
      }
      childCount = childIds.size;

      const parentId = String(
        customerDoc.data.parentCompanyId ||
          customerDoc.data.parentLeadId ||
          customerDoc.data.parentProspectPlusId ||
          ''
      ).trim();

      if (parentId && !customerDoc.data.parentCompanyName) {
        const parentSnap =
          (await adminDb.collection('companies').doc(parentId).get().catch(() => null)) ||
          (await adminDb.collection('leads').doc(parentId).get().catch(() => null));
        if (parentSnap?.exists) {
          const pData = parentSnap.data() || {};
          resolvedParentName = String(pData.companyName || pData.name || '').trim() || undefined;
        }
      }
    }

    const multiInfo = resolveMultiCustomerInfo(customerDoc?.data, childCount);
    if (resolvedParentName && !multiInfo.parentCompanyName) {
      multiInfo.parentCompanyName = resolvedParentName;
    }

    const effectiveLeadId = customerDoc?.id || leadId;
    const effectiveNsId =
      netsuiteId ||
      String(
        customerDoc?.data?.customerEntityId ||
          customerDoc?.data?.entityId ||
          customerDoc?.data?.netsuiteId ||
          ''
      ).trim();
    const effectiveNameLower = (
      companyName ||
      String(customerDoc?.data?.companyName || customerDoc?.data?.name || '')
    )
      .trim()
      .toLowerCase();

    const openEnquiries = allEnquiries
      .filter((e) => {
        if (!isOpenEnquiry(e)) return false;
        if (effectiveLeadId && e.leadId === effectiveLeadId) return true;
        if (effectiveNsId && e.netsuiteId && e.netsuiteId.toLowerCase() === effectiveNsId.toLowerCase()) return true;
        if (effectiveNameLower && e.companyName?.trim().toLowerCase() === effectiveNameLower) return true;
        return false;
      })
      .map((e) => ({
        id: e.id,
        companyName: e.companyName,
        invoiceNumber: e.invoiceNumber,
        enquiryType: e.enquiryType,
        enquiryTypes: e.enquiryTypes,
        enquiryTypeLabels: e.enquiryTypeLabels,
        status: e.status,
        owner: e.owner,
        summary: e.summary,
        createdAt: e.createdAt,
        isMultiCustomer: e.isMultiCustomer ?? multiInfo.isMultiCustomer,
        multiCustomerRole: e.multiCustomerRole ?? multiInfo.role,
        parentCompanyName: e.parentCompanyName ?? multiInfo.parentCompanyName,
      }));

    return NextResponse.json({
      success: true,
      isMultiCustomer: multiInfo.isMultiCustomer,
      multiCustomerRole: multiInfo.role,
      parentCompanyId: multiInfo.parentCompanyId,
      parentCompanyName: multiInfo.parentCompanyName,
      accountType: multiInfo.accountType,
      childCount,
      openEnquiries,
    });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/customer-context] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load customer context',
        isMultiCustomer: false,
        childCount: 0,
        openEnquiries: [],
      },
      { status: 500 }
    );
  }
}
