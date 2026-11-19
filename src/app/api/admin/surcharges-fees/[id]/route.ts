import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';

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
    const snap = await db.collection('surcharges_and_fees').doc(id).get();
    if (!snap.exists) {
      return NextResponse.json({ error: 'Surcharge / fee item not found.' }, { status: 404 });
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
        { error: 'Unauthorized: Only Admins and Finance Managers can update surcharges & fees.' },
        { status: 403 }
      );
    }

    const db = getFirestore(adminApp);
    const docRef = db.collection('surcharges_and_fees').doc(id);
    const existing = await docRef.get();
    if (!existing.exists) {
      return NextResponse.json({ error: 'Surcharge / fee item not found.' }, { status: 404 });
    }

    const cleanUpdates: Record<string, any> = {
      isAutoCalculated: true,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: requestorUid,
    };

    if (updates.name !== undefined) cleanUpdates.name = String(updates.name).trim();
    if (updates.code !== undefined) cleanUpdates.code = String(updates.code).trim();
    if (updates.netsuiteItemName !== undefined) {
      cleanUpdates.netsuiteItemName = String(updates.netsuiteItemName).trim();
    }
    if (updates.netsuiteItemId !== undefined) {
      cleanUpdates.netsuiteItemId = updates.netsuiteItemId ? String(updates.netsuiteItemId).trim() : null;
    }
    if (updates.calculationType !== undefined) {
      cleanUpdates.calculationType =
        updates.calculationType === 'percentage' || updates.calculationType === 'fixed'
          ? updates.calculationType
          : 'auto';
    }
    if (updates.defaultRate !== undefined) {
      cleanUpdates.defaultRate =
        updates.defaultRate !== '' && updates.defaultRate !== null && !isNaN(Number(updates.defaultRate))
          ? Number(updates.defaultRate)
          : null;
    }
    if (updates.gstApplicable !== undefined) cleanUpdates.gstApplicable = updates.gstApplicable;
    if (updates.partnerCommissionModel !== undefined) {
      cleanUpdates.partnerCommissionModel = updates.partnerCommissionModel;
    }
    if (updates.partnerCommissionRate !== undefined) {
      cleanUpdates.partnerCommissionRate =
        updates.partnerCommissionRate !== '' && updates.partnerCommissionRate !== null
          ? (isNaN(Number(updates.partnerCommissionRate))
              ? updates.partnerCommissionRate
              : Number(updates.partnerCommissionRate))
          : null;
    }
    if (updates.revenueAccountCode !== undefined) {
      cleanUpdates.revenueAccountCode = String(updates.revenueAccountCode).trim();
    }
    if (updates.commissionAccountCode !== undefined) {
      cleanUpdates.commissionAccountCode = updates.commissionAccountCode
        ? String(updates.commissionAccountCode).trim()
        : null;
    }
    if (updates.description !== undefined) {
      cleanUpdates.description = String(updates.description).trim();
    }
    if (typeof updates.isActive === 'boolean') {
      cleanUpdates.isActive = updates.isActive;
    }

    await docRef.set(cleanUpdates, { merge: true });
    const updatedSnap = await docRef.get();

    return NextResponse.json({
      success: true,
      item: { id: updatedSnap.id, ...updatedSnap.data() },
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to update surcharge / fee item.' },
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
        { error: 'Unauthorized: Only Admins and Finance Managers can delete surcharges & fees.' },
        { status: 403 }
      );
    }

    const db = getFirestore(adminApp);
    await db.collection('surcharges_and_fees').doc(id).delete();

    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Failed to delete surcharge / fee item.' },
      { status: 500 }
    );
  }
}
