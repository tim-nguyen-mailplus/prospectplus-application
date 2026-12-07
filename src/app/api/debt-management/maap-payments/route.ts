import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { canAccessDebtManagement } from '@/lib/lead-permissions';
import {
  clearMaapPaymentsData,
  getMaapPaymentsData,
  saveMaapPaymentsData,
} from '@/lib/debt-management-server';
import type { DebtMaapPaymentRecord } from '@/lib/debt-management-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

async function authorizeDebtCaller(req: NextRequest): Promise<{
  allowed: boolean;
  uid: string;
  name: string;
  email: string;
}> {
  const uid = (req.headers.get('x-user-uid') || '').trim();
  const email = (req.headers.get('x-user-email') || '').trim().toLowerCase();
  const name = (req.headers.get('x-user-name') || 'Debt Team Specialist').trim();
  const role = (req.headers.get('x-user-role') || '').trim();

  if (!uid) {
    return { allowed: false, uid, name, email };
  }

  const userDoc = await db.collection('users').doc(uid).get().catch(() => null);
  const userData = userDoc?.exists ? userDoc.data() : null;
  const resolvedRole = userData?.activeRole || userData?.role || role;
  const allowed = canAccessDebtManagement(
    { ...(userData || {}), role: resolvedRole },
    Boolean(userData?.isSuperAdmin),
    uid
  );

  return {
    allowed,
    uid,
    name:
      `${userData?.firstName || ''} ${userData?.lastName || ''}`.trim() ||
      userData?.displayName ||
      name,
    email: userData?.email || email,
  };
}

export async function GET(req: NextRequest) {
  try {
    const auth = await authorizeDebtCaller(req);
    if (!auth.allowed) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
    }

    const { metadata, records } = await getMaapPaymentsData(db);
    return NextResponse.json({
      success: true,
      metadata,
      recordCount: records.length,
    });
  } catch (error: any) {
    console.error('[GET /api/debt-management/maap-payments] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load MAAP payments metadata.' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const auth = await authorizeDebtCaller(req);
    if (!auth.allowed) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
    }

    const body = await req.json();
    const fileName = String(body?.fileName || 'MAAP Upload.xlsx').trim();
    const rawRecords = Array.isArray(body?.records) ? body.records : [];

    if (rawRecords.length === 0) {
      return NextResponse.json(
        { success: false, message: 'No valid MAAP payment rows were found in the uploaded file.' },
        { status: 400 }
      );
    }

    if (rawRecords.length > 3500) {
      return NextResponse.json(
        {
          success: false,
          message: `File contains ${rawRecords.length} rows, which exceeds the 3,500 row limit per upload.`,
        },
        { status: 400 }
      );
    }

    const sanitized: DebtMaapPaymentRecord[] = rawRecords.map((r: any, idx: number) => ({
      id: String(r?.id || r?.internalId || r?.documentNumber || `maap-${idx + 1}`),
      period: r?.period ? String(r.period).trim() : null,
      date: r?.date ? String(r.date).trim() : null,
      documentNumber: r?.documentNumber ? String(r.documentNumber).trim() : null,
      paymentCategory: r?.paymentCategory ? String(r.paymentCategory).trim() : null,
      paymentType: r?.paymentType ? String(r.paymentType).trim() : null,
      internalId: r?.internalId ? String(r.internalId).trim() : null,
      type: r?.type ? String(r.type).trim() : null,
      amount: Number.isFinite(Number(r?.amount)) ? Number(Number(r.amount).toFixed(2)) : 0,
      proposedCustomerRaw: r?.proposedCustomerRaw ? String(r.proposedCustomerRaw).trim() : null,
      proposedAccountNumber: r?.proposedAccountNumber ? String(r.proposedAccountNumber).trim() : null,
      proposedCustomerName: r?.proposedCustomerName ? String(r.proposedCustomerName).trim() : null,
      maapClientAccount: r?.maapClientAccount ? String(r.maapClientAccount).trim() : null,
    }));

    const metadata = await saveMaapPaymentsData(db, {
      fileName,
      records: sanitized,
      uploadedByUid: auth.uid,
      uploadedByName: auth.name,
      uploadedByEmail: auth.email,
    });

    return NextResponse.json({
      success: true,
      metadata,
    });
  } catch (error: any) {
    console.error('[POST /api/debt-management/maap-payments] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to save MAAP payment records.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const auth = await authorizeDebtCaller(req);
    if (!auth.allowed) {
      return NextResponse.json({ success: false, message: 'Unauthorized' }, { status: 403 });
    }

    await clearMaapPaymentsData(db);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    console.error('[DELETE /api/debt-management/maap-payments] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to clear MAAP payment records.' },
      { status: 500 }
    );
  }
}
