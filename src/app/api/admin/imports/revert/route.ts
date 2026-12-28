import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeImportAccess,
  isValidImportType,
  revertImportBatch,
} from '@/lib/import-revert-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const importType = body?.importType;
  const batchId = String(body?.batchId || '').trim();

  if (!isValidImportType(importType)) {
    return NextResponse.json(
      { success: false, message: 'Invalid or missing importType.' },
      { status: 400 }
    );
  }

  if (!batchId) {
    return NextResponse.json(
      { success: false, message: 'batchId is required.' },
      { status: 400 }
    );
  }

  const auth = await authorizeImportAccess(req, importType);
  if (auth.errorResponse || !auth.user) {
    return auth.errorResponse!;
  }

  const { user } = auth;

  try {
    const result = await revertImportBatch({
      importType,
      batchId,
      revertedBy: user.userProfile?.displayName || user.email || user.uid,
      revertedByEmail: user.email || null,
      revertedByUid: user.uid,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error: any) {
    const msg = String(error?.message || 'Revert failed.');
    if (msg.startsWith('NOT_FOUND:')) {
      return NextResponse.json(
        { success: false, message: msg.replace('NOT_FOUND:', '') },
        { status: 404 }
      );
    }
    if (msg.startsWith('ALREADY_REVERTED:')) {
      return NextResponse.json(
        { success: false, message: msg.replace('ALREADY_REVERTED:', '') },
        { status: 400 }
      );
    }
    console.error(`[API /admin/imports/revert POST type=${importType}] error:`, error);
    return NextResponse.json(
      { success: false, message: msg },
      { status: 500 }
    );
  }
}
