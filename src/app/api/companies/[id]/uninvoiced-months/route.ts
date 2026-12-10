import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import {
  canFranchiseeAccessLead,
  EXCLUDED_ACCOUNTING_UIDS,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import { extractCompanyUninvoicedMonths } from '@/lib/company-uninvoiced-months';
import type { RawCompletionDoc } from '@/lib/invoicing-completion-utils';
import type { Lead, UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    const token = authHeader.slice(7).trim();
    if (!token) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      );
    }

    let uid = '';
    try {
      const decoded = await adminApp.auth().verifyIdToken(token);
      uid = decoded.uid;
    } catch {
      return NextResponse.json(
        { success: false, error: 'Invalid authentication token' },
        { status: 401 }
      );
    }

    if (EXCLUDED_ACCOUNTING_UIDS.includes(uid)) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    const resolvedParams = await params;
    const companyId = String(resolvedParams.id || '').trim();
    if (!companyId) {
      return NextResponse.json(
        { success: false, error: 'Missing company ID' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const [userDoc, companyDoc, leadDoc] = await Promise.all([
      db.collection('users').doc(uid).get(),
      db.collection('companies').doc(companyId).get(),
      db.collection('leads').doc(companyId).get(),
    ]);

    const targetDoc = companyDoc.exists ? companyDoc : leadDoc.exists ? leadDoc : null;
    if (!targetDoc) {
      return NextResponse.json(
        { success: false, error: 'Company not found' },
        { status: 404 }
      );
    }

    const targetData = { id: targetDoc.id, ...(targetDoc.data() || {}) } as Lead;
    const userProfile = userDoc.exists
      ? ({ uid, ...(userDoc.data() || {}) } as UserProfile)
      : null;

    if (
      userProfile &&
      isFranchiseeRole(userProfile) &&
      !canFranchiseeAccessLead(targetData, userProfile)
    ) {
      return NextResponse.json(
        { success: false, error: 'Forbidden' },
        { status: 403 }
      );
    }

    const candidateIds = new Set<string>(
      [
        targetDoc.id,
        companyId,
        (targetData as any).entityId,
        (targetData as any).prospectPlusId,
        (targetData as any).netsuiteId,
      ]
        .map((v) => String(v || '').trim())
        .filter(Boolean)
    );

    const [invoicesSnap, completionsSnap] = await Promise.all([
      targetDoc.ref
        .collection('invoices')
        .select('billingMonth', 'invoiceDate', 'invoiceType', 'type', 'invoice_type', 'invoiceStatus', 'status')
        .get()
        .catch(() => null),
      db
        .collection('franchisee_invoicing_completions')
        .select(
          'billingMonth',
          'billingMonthLabel',
          'franchiseeName',
          'completedAt',
          'submittedByName',
          'noServicesCustomers',
          'accountsAssistanceCustomers',
          'salesFollowupCustomers',
          'cancelledCustomers',
          'reconciliations'
        )
        .get(),
    ]);

    const companyInvoices = invoicesSnap
      ? invoicesSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      : [];

    const completionDocs: RawCompletionDoc[] = completionsSnap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<RawCompletionDoc, 'id'>),
    }));

    const uninvoicedMonths = extractCompanyUninvoicedMonths({
      candidateIds,
      completionDocs,
      companyInvoices,
    });

    return NextResponse.json({
      success: true,
      uninvoicedMonths,
    });
  } catch (error: any) {
    console.error('[GET /api/companies/[id]/uninvoiced-months] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Failed to load uninvoiced months',
      },
      { status: 500 }
    );
  }
}
