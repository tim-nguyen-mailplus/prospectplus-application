import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import {
  captureExtrasBatch,
  queryCapturedExtras,
  type IncomingExtraCaptureItem,
} from '@/lib/captured-extras-server';
import type { CapturedExtraStatus } from '@/lib/types';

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
    const { searchParams } = new URL(req.url);
    const billingMonth = searchParams.get('billingMonth') || undefined;
    const statusParam = (searchParams.get('status') || 'pending') as CapturedExtraStatus | 'all';

    const extras = await queryCapturedExtras(db, {
      companyId: id,
      billingMonth,
      status: statusParam,
    });

    return NextResponse.json({
      success: true,
      count: extras.length,
      extras,
    });
  } catch (error: any) {
    console.error('[API /api/v1/companies/[id]/extras GET] error:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}

export async function POST(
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
    const body = await req.json();
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, message: 'Invalid JSON payload.' },
        { status: 400 }
      );
    }

    const items: IncomingExtraCaptureItem[] = Array.isArray(body.extras)
      ? body.extras
      : Array.isArray(body.items)
        ? body.items
        : [body];

    const result = await captureExtrasBatch(db, items, {
      companyId: id,
      serviceDate: body.serviceDate,
      billingMonth: body.billingMonth,
      capturedBy: body.capturedBy,
    });

    const status = result.createdCount > 0 ? 201 : 200;
    return NextResponse.json(
      {
        success: true,
        createdCount: result.createdCount,
        reusedCount: result.reusedCount,
        extras: result.extras,
      },
      { status }
    );
  } catch (error: any) {
    const msg = error?.message || 'Internal Server Error';
    const isClientErr =
      msg.includes('missing required') ||
      msg.includes('must specify') ||
      msg.includes('must be an object') ||
      msg.includes('At least one') ||
      msg.includes('Maximum 100') ||
      msg.includes('not found');
    const status = msg.includes('not found') ? 404 : isClientErr ? 400 : 500;
    if (status === 500) {
      console.error('[API /api/v1/companies/[id]/extras POST] error:', error);
    }
    return NextResponse.json({ success: false, message: msg }, { status });
  }
}
