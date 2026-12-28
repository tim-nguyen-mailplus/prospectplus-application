import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeImportAccess,
  isValidImportType,
  recordImportBatch,
} from '@/lib/import-revert-server';
import type { GenericRevertOperation, ImportBatchSummary } from '@/lib/import-revert-types';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null);
  const importType = body?.importType;

  if (!isValidImportType(importType)) {
    return NextResponse.json(
      { success: false, message: 'Invalid or missing importType.' },
      { status: 400 }
    );
  }

  const auth = await authorizeImportAccess(req, importType);
  if (auth.errorResponse || !auth.user) {
    return auth.errorResponse!;
  }

  const { user } = auth;
  const fileName = String(body?.fileName || `${importType}_import.csv`).trim();
  const summary: ImportBatchSummary = body?.summary && typeof body.summary === 'object' ? body.summary : {};
  const operations: GenericRevertOperation[] = Array.isArray(body?.operations) ? body.operations : [];

  try {
    const batchId = await recordImportBatch({
      importType,
      fileName,
      importedBy: user.userProfile?.displayName || user.email || user.uid,
      importedByEmail: user.email || null,
      importedByUid: user.uid,
      summary,
      operations,
    });

    return NextResponse.json({
      success: true,
      batchId,
    });
  } catch (error: any) {
    console.error(`[API /admin/imports/record POST type=${importType}] error:`, error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to record import batch.' },
      { status: 500 }
    );
  }
}
