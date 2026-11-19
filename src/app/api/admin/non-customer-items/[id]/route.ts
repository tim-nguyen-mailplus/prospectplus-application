import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { DEFAULT_CHART_OF_ACCOUNTS, GLAccountType } from '@/lib/accounting-types';

async function checkCatalogEditAuth(requestorUid?: string): Promise<boolean> {
  if (!requestorUid) return false;
  if (EXCLUDED_ACCOUNTING_UIDS.includes(requestorUid)) return false;
  if (SUPER_ADMIN_UIDS.includes(requestorUid)) return true;

  const db = getFirestore(adminApp);
  const userDoc = await db.collection('users').doc(requestorUid).get();
  if (!userDoc.exists) return false;

  const uData = userDoc.data() || {};
  if (uData.isSuperAdmin === true) return true;

  const emailLower = String(uData.email || '').trim().toLowerCase();
  if (emailLower === 'aleyna.harnett@mailplus.com.au') return false;

  const role = String(uData.activeRole || uData.defaultRole || uData.role || '').trim().toLowerCase();
  const assignedRoles = Array.isArray(uData.assignedRoles)
    ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
    : [];

  const allowedEditRoles = [
    'admin',
    'super_admin',
    'super admin',
    'superadmin',
    'super user',
    'finance manager',
    'finanace manager',
  ];

  return allowedEditRoles.includes(role) || assignedRoles.some((r) => allowedEditRoles.includes(r));
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const db = getFirestore(adminApp);
    const snap = await db.collection('non_customer_items').doc(id).get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Non-customer item not found.' }, { status: 404 });
    }
    return NextResponse.json({ success: true, item: { id: snap.id, ...snap.data() } });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to load item.' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const body = await req.json();
    const { requestorUid, ...updates } = body;

    if (!(await checkCatalogEditAuth(requestorUid))) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Admins and Finance Managers can update non-customer items.' },
        { status: 403 }
      );
    }

    const db = getFirestore(adminApp);
    const docRef = db.collection('non_customer_items').doc(id);
    const existing = await docRef.get();
    if (!existing.exists) {
      return NextResponse.json({ error: 'Non-customer item not found.' }, { status: 404 });
    }

    const cleanUpdates: Record<string, any> = {
      commissionModel: 'No Franchisee Commission',
      commissionRate: 0,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: requestorUid,
    };

    if (updates.name !== undefined) cleanUpdates.name = String(updates.name).trim();
    if (updates.netsuiteItemName !== undefined) {
      cleanUpdates.netsuiteItemName = String(updates.netsuiteItemName).trim();
    }
    if (updates.netsuiteAccountCode !== undefined) {
      cleanUpdates.netsuiteAccountCode = String(updates.netsuiteAccountCode).trim();
    }
    if (updates.netsuiteAccountName !== undefined) {
      cleanUpdates.netsuiteAccountName = String(updates.netsuiteAccountName).trim();
    }
    if (updates.glAccountCode !== undefined) {
      const code = String(updates.glAccountCode).trim();
      const coa = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code);
      cleanUpdates.glAccountCode = code;
      cleanUpdates.glAccountName = String(updates.glAccountName || coa?.name || '').trim();
      if (updates.glAccountType || coa?.type) {
        cleanUpdates.glAccountType = (updates.glAccountType || coa?.type) as GLAccountType;
      }
    }
    if (updates.excludeFromFinancialManagement !== undefined) {
      cleanUpdates.excludeFromFinancialManagement = Boolean(updates.excludeFromFinancialManagement);
    }
    if (updates.description !== undefined) {
      cleanUpdates.description = String(updates.description || '').trim();
    }
    if (updates.isActive !== undefined) {
      cleanUpdates.isActive = Boolean(updates.isActive);
    }

    await docRef.set(cleanUpdates, { merge: true });
    const updatedSnap = await docRef.get();

    return NextResponse.json({
      success: true,
      item: { id: updatedSnap.id, ...updatedSnap.data() },
    });
  } catch (err: any) {
    console.error('[NonCustomerItems PATCH] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to update non-customer item.' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const requestorUid = searchParams.get('requestorUid') || undefined;

    if (!(await checkCatalogEditAuth(requestorUid))) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Admins and Finance Managers can delete non-customer items.' },
        { status: 403 }
      );
    }

    const db = getFirestore(adminApp);
    await db.collection('non_customer_items').doc(id).delete();
    return NextResponse.json({ success: true, id });
  } catch (err: any) {
    console.error('[NonCustomerItems DELETE] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to delete non-customer item.' },
      { status: 500 }
    );
  }
}
