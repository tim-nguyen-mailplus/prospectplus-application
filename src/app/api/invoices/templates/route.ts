import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { canManageInvoiceTemplates } from '@/lib/lead-permissions';
import type { CustomerInvoiceTemplate } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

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
    String(userData.activeRole || '').toLowerCase().includes('super') ||
    Boolean(userData.isSuperAdmin) ||
    Boolean(userData.superAdmin);

  if (!canManageInvoiceTemplates(userData, isSuperAdmin, requestorUid)) {
    return {
      authorized: false as const,
      status: 403,
      error:
        'Unauthorized: Restricted to Finance, Finance Manager, Admin, and SuperAdmin roles.',
    };
  }

  return { authorized: true as const, userData };
}

export interface EnrichedInvoiceTemplate extends CustomerInvoiceTemplate {
  franchisee?: string;
  companyStatus?: string;
  entityId?: string;
}

/**
 * GET /api/invoices/templates
 * Lists all customer invoice templates across signed companies, along with
 * lightweight company records for creating new templates and CSV import matching.
 */
export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeRequestor(req);
    if (!auth.authorized) {
      return NextResponse.json(
        { success: false, error: auth.error },
        { status: auth.status }
      );
    }

    const [companiesSnap, templatesSnap] = await Promise.all([
      db.collection('companies').get(),
      db.collectionGroup('invoice_templates').get(),
    ]);

    const companyMap = new Map<string, Record<string, any>>();
    const companies: Array<Record<string, any>> = [];

    for (const docSnap of companiesSnap.docs) {
      const d = docSnap.data() || {};
      const companyRecord = {
        id: docSnap.id,
        companyName: String(d.companyName || d.customerName || d.name || '').trim(),
        entityId: d.entityId || '',
        prospectPlusId: d.prospectPlusId || '',
        internalId: d.internalId || d.internalid || '',
        customerId: d.customerId || '',
        franchisee: String(d.franchisee || d.franchiseeName || '').trim(),
        status: String(d.status || '').trim(),
        services: Array.isArray(d.services) ? d.services : [],
        accountAdminFee: d.accountAdminFee,
        accountAdminFeeNotApplicable: d.accountAdminFeeNotApplicable,
        serviceFuelSurcharge: d.serviceFuelSurcharge,
        hasInvoiceTemplate: Boolean(d.hasInvoiceTemplate),
      };
      companyMap.set(docSnap.id, companyRecord);
      companies.push(companyRecord);
    }

    companies.sort((a, b) =>
      String(a.companyName || '').localeCompare(String(b.companyName || ''), undefined, {
        numeric: true,
        sensitivity: 'base',
      })
    );

    // Deduplicate templates by companyId, preferring /companies/{id}/invoice_templates/* over /leads/{id}/invoice_templates/*
    const templatesByCompanyId = new Map<
      string,
      { isFromCompanies: boolean; data: EnrichedInvoiceTemplate }
    >();

    for (const tmplDoc of templatesSnap.docs) {
      const parentCol = tmplDoc.ref.parent.parent?.parent?.id; // 'companies' or 'leads'
      const parentDocId = tmplDoc.ref.parent.parent?.id || '';
      const raw = tmplDoc.data() as CustomerInvoiceTemplate;
      const companyId = String(raw.companyId || parentDocId).trim();
      if (!companyId) continue;

      const isFromCompanies = parentCol === 'companies';
      const existingEntry = templatesByCompanyId.get(companyId);
      if (existingEntry && existingEntry.isFromCompanies && !isFromCompanies) {
        continue;
      }

      const comp = companyMap.get(companyId);
      const enriched: EnrichedInvoiceTemplate = {
        ...raw,
        id: raw.id || tmplDoc.id || 'default',
        companyId,
        companyName: String(
          comp?.companyName || raw.companyName || 'Unnamed Customer'
        ).trim(),
        customerId: String(
          comp?.entityId ||
            comp?.prospectPlusId ||
            comp?.internalId ||
            raw.customerId ||
            companyId
        ).trim(),
        entityId: comp?.entityId || '',
        franchisee: comp?.franchisee || raw.location || '',
        companyStatus: comp?.status || '',
        lines: Array.isArray(raw.lines) ? raw.lines : [],
      };

      templatesByCompanyId.set(companyId, {
        isFromCompanies,
        data: enriched,
      });
    }

    const templates = Array.from(templatesByCompanyId.values())
      .map((entry) => entry.data)
      .sort((a, b) =>
        String(a.companyName || '').localeCompare(String(b.companyName || ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        })
      );

    return NextResponse.json({
      success: true,
      templates,
      companies,
    });
  } catch (error: any) {
    console.error('[API /api/invoices/templates] GET error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to fetch customer invoice templates',
      },
      { status: 500 }
    );
  }
}
