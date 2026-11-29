import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import {
  CAPTURED_EXTRAS_COLLECTION,
  loadActiveExtraCatalog,
} from '@/lib/captured-extras-server';
import {
  deriveBillingMonthSydney,
  resolveCapturedExtraPricing,
} from '@/lib/captured-extras';
import type { CapturedExtra } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized. Valid API key required.' },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const docSnap = await db.collection(CAPTURED_EXTRAS_COLLECTION).doc(id).get();
    if (!docSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Captured extra not found.' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      extra: { id: docSnap.id, ...docSnap.data() },
    });
  } catch (error: any) {
    console.error('[API /api/v1/extras/[id] GET] error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized. Valid API key required.' },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const docRef = db.collection(CAPTURED_EXTRAS_COLLECTION).doc(id);
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Captured extra not found.' },
        { status: 404 }
      );
    }

    const existing = docSnap.data() as CapturedExtra;
    if (existing.status === 'invoiced') {
      return NextResponse.json(
        { success: false, message: 'Cannot modify an extra that has already been invoiced.' },
        { status: 409 }
      );
    }

    const body = await req.json();
    const catalog = await loadActiveExtraCatalog(db);

    const pricing = resolveCapturedExtraPricing(
      {
        itemId: body.itemId ?? existing.itemId,
        itemCode: body.itemCode ?? existing.itemCode,
        itemName: body.itemName ?? existing.itemName,
        qty: body.qty ?? existing.qty,
        rate: body.rate !== undefined ? body.rate : existing.rate,
        isFixedRate: body.isFixedRate ?? existing.isFixedRate,
      },
      catalog
    );

    const { serviceDate, billingMonth } = deriveBillingMonthSydney(
      body.serviceDate ?? existing.serviceDate,
      body.billingMonth ?? existing.billingMonth
    );

    const updates: Partial<CapturedExtra> = {
      itemId: pricing.itemId,
      itemCode: pricing.itemCode,
      itemName: pricing.itemName,
      isFixedRate: pricing.isFixedRate,
      qty: pricing.qty,
      rate: pricing.rate,
      amount: pricing.amount,
      gstApplicable: pricing.gstApplicable,
      serviceDate,
      billingMonth,
      updatedAt: new Date().toISOString(),
    };

    if (body.notes !== undefined) {
      updates.notes = String(body.notes || '').trim();
    }

    await docRef.update(updates);
    const updatedSnap = await docRef.get();

    return NextResponse.json({
      success: true,
      extra: { id: updatedSnap.id, ...updatedSnap.data() },
    });
  } catch (error: any) {
    console.error('[API /api/v1/extras/[id] PATCH] error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized. Valid API key required.' },
      { status: 401 }
    );
  }

  try {
    const { id } = await params;
    const docRef = db.collection(CAPTURED_EXTRAS_COLLECTION).doc(id);
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      return NextResponse.json(
        { success: false, message: 'Captured extra not found.' },
        { status: 404 }
      );
    }

    const existing = docSnap.data() as CapturedExtra;
    if (existing.status === 'invoiced') {
      return NextResponse.json(
        { success: false, message: 'Cannot cancel an extra that has already been invoiced.' },
        { status: 409 }
      );
    }

    await docRef.update({
      status: 'cancelled',
      updatedAt: new Date().toISOString(),
    });

    return NextResponse.json({
      success: true,
      message: 'Captured extra cancelled.',
      id,
    });
  } catch (error: any) {
    console.error('[API /api/v1/extras/[id] DELETE] error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
