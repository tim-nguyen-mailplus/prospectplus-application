import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';

async function checkCatalogViewAuth(requestorUid?: string): Promise<boolean> {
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

  const allowedRoles = [
    'admin',
    'super_admin',
    'super admin',
    'super user',
    'superadmin',
    'finance',
    'debt management',
    'finance manager',
    'finanace manager'
  ];

  return allowedRoles.includes(role) || assignedRoles.some((r) => allowedRoles.includes(r));
}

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

  // Strictly exclude 'finance' - only Admins, SuperAdmins, and Finance Managers can edit/delete
  const allowedEditRoles = [
    'admin',
    'super_admin',
    'super admin',
    'super user',
    'superadmin',
    'finance manager',
    'finanace manager'
  ];

  return allowedEditRoles.includes(role) || assignedRoles.some((r) => allowedEditRoles.includes(r));
}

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
  try {
    const { id } = await params;
    const body = await req.json();
    const { requestorUid, updates } = body;

    const isAuthorized = await checkCatalogEditAuth(requestorUid);
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admins and Finance Managers can edit products.' },
        { status: 403 }
      );
    }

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
      updatedBy: requestorUid || 'admin',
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
  try {
    const { id } = await params;
    const { searchParams } = new URL(req.url);
    const requestorUid = searchParams.get('requestorUid') || undefined;
    const permanent = searchParams.get('permanent') === 'true';

    const isAuthorized = await checkCatalogEditAuth(requestorUid);
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admins and Finance Managers can edit products.' },
        { status: 403 }
      );
    }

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
        updatedBy: requestorUid || 'admin',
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

