import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { logInvoiceActivity, type InvoiceActivitySource } from '@/lib/invoice-activity-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

async function resolveInvoicePath(rawCompanyId: string, rawInvoiceId: string) {
  let companyDocId = rawCompanyId;
  let compSnap = await db.collection('companies').doc(companyDocId).get();
  if (!compSnap.exists) {
    const leadSnap = await db.collection('leads').doc(companyDocId).get();
    if (leadSnap.exists) {
      compSnap = leadSnap;
    }
  }

  let targetInvoiceDocId = rawInvoiceId;
  const invRef = db.collection('companies').doc(companyDocId).collection('invoices');
  let invSnap = await invRef.doc(targetInvoiceDocId).get();

  if (!invSnap.exists) {
    const cleanTarget = rawInvoiceId.replace(/^#/, '').trim().toLowerCase();
    const allSnap = await invRef.get();
    const matched = allSnap.docs.find((d) => {
      const data = d.data() || {};
      return [
        d.id,
        data.invoiceInternalID,
        data.invoiceDocumentID,
        data.documentId,
        data.invoiceNum,
        data.id,
      ].some((c) => c != null && String(c).replace(/^#/, '').trim().toLowerCase() === cleanTarget);
    });
    if (matched) {
      targetInvoiceDocId = matched.id;
      invSnap = matched;
    }
  }

  return { companyDocId, targetInvoiceDocId, exists: compSnap.exists && invSnap.exists };
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string }> }
) {
  try {
    const { id, invoiceId } = await params;
    const rawCompanyId = decodeURIComponent(String(id || '').trim());
    const rawInvoiceId = decodeURIComponent(String(invoiceId || '').trim());

    const resolved = await resolveInvoicePath(rawCompanyId, rawInvoiceId);
    if (!resolved.exists) {
      return NextResponse.json({ success: false, message: 'Invoice not found' }, { status: 404 });
    }

    const [compSnap, leadSnap] = await Promise.all([
      db
        .collection('companies')
        .doc(resolved.companyDocId)
        .collection('invoices')
        .doc(resolved.targetInvoiceDocId)
        .collection('activity')
        .get()
        .catch(() => null),
      db
        .collection('leads')
        .doc(resolved.companyDocId)
        .collection('invoices')
        .doc(resolved.targetInvoiceDocId)
        .collection('activity')
        .get()
        .catch(() => null),
    ]);

    const map = new Map<string, any>();
    for (const snap of [compSnap, leadSnap]) {
      if (!snap) continue;
      for (const d of snap.docs) {
        if (!map.has(d.id)) map.set(d.id, { id: d.id, ...d.data() });
      }
    }

    const activity = Array.from(map.values()).sort(
      (a, b) => new Date(b?.date || 0).getTime() - new Date(a?.date || 0).getTime()
    );

    return NextResponse.json({ success: true, activity });
  } catch (error: any) {
    console.error('[GET /api/companies/[id]/invoices/[invoiceId]/activity] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; invoiceId: string }> }
) {
  try {
    const { id, invoiceId } = await params;
    const rawCompanyId = decodeURIComponent(String(id || '').trim());
    const rawInvoiceId = decodeURIComponent(String(invoiceId || '').trim());

    const apiKeyHeader = req.headers.get('x-api-key');
    const { searchParams } = new URL(req.url);
    const providedKey = apiKeyHeader || searchParams.get('api_key');
    const API_KEY = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

    const body = await req.json().catch(() => ({}));
    const notes = String(body?.notes || '').trim();
    const requestorUid = String(body?.requestorUid || '').trim();

    if (!API_KEY || providedKey !== API_KEY) {
      if (!requestorUid) {
        return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 401 });
      }
      const userSnap = await db.collection('users').doc(requestorUid).get();
      if (!userSnap.exists) {
        return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
      }
    }

    if (!notes) {
      return NextResponse.json(
        { success: false, message: 'Note content is required.' },
        { status: 400 }
      );
    }

    const resolved = await resolveInvoicePath(rawCompanyId, rawInvoiceId);
    if (!resolved.exists) {
      return NextResponse.json({ success: false, message: 'Invoice not found' }, { status: 404 });
    }

    const source: InvoiceActivitySource = providedKey ? 'api' : 'app_ui';
    const activityId = await logInvoiceActivity(db, {
      companyId: resolved.companyDocId,
      invoiceId: resolved.targetInvoiceDocId,
      type: 'Note',
      source,
      notes,
      author: body?.author || body?.requestorName,
      authorEmail: body?.authorEmail || body?.requestorEmail,
      requestorUid,
    });

    return NextResponse.json({
      success: true,
      activityId,
      message: 'Activity note recorded.',
    });
  } catch (error: any) {
    console.error('[POST /api/companies/[id]/invoices/[invoiceId]/activity] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
