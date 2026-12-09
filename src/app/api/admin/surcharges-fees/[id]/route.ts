import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireCatalogRead, requireCatalogEdit } from '@/lib/catalog-auth';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireCatalogRead(req);
  if (errorResponse) return errorResponse;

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
  const { user, errorResponse } = await requireCatalogEdit(req);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    const body = await req.json();
    const { ...updates } = body;

    const db = getFirestore(adminApp);
    const docRef = db.collection('surcharges_and_fees').doc(id);
    const existing = await docRef.get();
    if (!existing.exists) {
      return NextResponse.json({ error: 'Surcharge / fee item not found.' }, { status: 404 });
    }

    const cleanUpdates: Record<string, any> = {
      isAutoCalculated: true,
      updatedAt: FieldValue.serverTimestamp(),
      updatedBy: user.uid,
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
  const { errorResponse } = await requireCatalogEdit(req);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;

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
