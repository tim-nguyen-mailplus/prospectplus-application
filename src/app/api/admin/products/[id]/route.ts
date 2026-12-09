import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireCatalogRead, requireCatalogEdit } from '@/lib/catalog-auth';

function parseNumber(val: any): number | undefined {
  if (val === undefined || val === null || val === '') return undefined;
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(num) ? undefined : num;
}

// GET /api/admin/products/[id]
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse } = await requireCatalogRead(req);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    const db = getFirestore(adminApp);
    const docSnap = await db.collection('products').doc(id).get();

    if (!docSnap.exists) {
      return NextResponse.json({ success: false, message: 'Product not found' }, { status: 404 });
    }

    const data = docSnap.data() || {};
    return NextResponse.json({
      success: true,
      product: {
        id: docSnap.id,
        ...data,
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || data.createdAt || null,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || data.lastUpdatedAt?.toDate?.()?.toISOString?.() || data.updatedAt || null,
      }
    });
  } catch (error: any) {
    console.error('Error fetching product:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to fetch product' },
      { status: 500 }
    );
  }
}

// PUT: Update product item, prices, commission rate, or franchisee overrides
export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireCatalogEdit(req);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    const body = await req.json();
    const { updates } = body;

    if (!updates || typeof updates !== 'object') {
      return NextResponse.json(
        { success: false, message: 'Updates payload must be an object.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const docRef = db.collection('products').doc(id);
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      return NextResponse.json({ success: false, message: 'Product not found' }, { status: 404 });
    }

    const payload: Record<string, any> = {
      ...updates,
      updatedAt: FieldValue.serverTimestamp(),
      lastUpdatedAt: FieldValue.serverTimestamp(),
      updatedBy: user.uid,
    };

    if (updates.salesPriceIncGst !== undefined) {
      const parsed = parseNumber(updates.salesPriceIncGst);
      payload.salesPriceIncGst = parsed ?? 0;
    }

    if (updates.salesPriceExcGst !== undefined) {
      const parsed = parseNumber(updates.salesPriceExcGst);
      payload.salesPriceExcGst = parsed ?? 0;
    }

    if (updates.purchasePriceExcGst !== undefined) {
      const parsed = parseNumber(updates.purchasePriceExcGst);
      payload.purchasePriceExcGst = parsed ?? 0;
    }

    if (updates.partnerCommissionRate !== undefined) {
      const parsed = parseNumber(updates.partnerCommissionRate);
      payload.partnerCommissionRate = parsed ?? 0;
    }

    if (updates.franchiseeCommissions) {
      payload.franchiseeCommissions = updates.franchiseeCommissions;
    }

    await docRef.set(payload, { merge: true });

    return NextResponse.json({
      success: true,
      message: 'Product updated successfully.',
      product: { id, ...docSnap.data(), ...payload }
    });
  } catch (error: any) {
    console.error('Error updating product:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update product' },
      { status: 500 }
    );
  }
}

// DELETE: Inactivate product (soft-delete) or toggle active
export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { user, errorResponse } = await requireCatalogEdit(req);
  if (errorResponse) return errorResponse;

  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const permanent = searchParams.get('permanent') === 'true';

    const db = getFirestore(adminApp);
    const docRef = db.collection('products').doc(id);
    const docSnap = await docRef.get();

    if (!docSnap.exists) {
      return NextResponse.json({ success: false, message: 'Product not found' }, { status: 404 });
    }

    if (permanent) {
      await docRef.delete();
      return NextResponse.json({ success: true, message: 'Product permanently deleted.' });
    } else {
      const currentActive = docSnap.data()?.isActive !== false;
      await docRef.update({
        isActive: !currentActive,
        updatedAt: FieldValue.serverTimestamp(),
        lastUpdatedAt: FieldValue.serverTimestamp(),
        updatedBy: user.uid,
      });
      return NextResponse.json({
        success: true,
        message: currentActive ? 'Product inactivated.' : 'Product reactivated.',
        isActive: !currentActive,
      });
    }
  } catch (error: any) {
    console.error('Error inactivating product:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to update product status' },
      { status: 500 }
    );
  }
}

