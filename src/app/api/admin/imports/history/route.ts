import { NextRequest, NextResponse } from 'next/server';
import {
  authorizeImportAccess,
  getImportHistory,
  isValidImportType,
} from '@/lib/import-revert-server';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const importType = req.nextUrl.searchParams.get('type');
  if (!isValidImportType(importType)) {
    return NextResponse.json(
      { success: false, message: 'Invalid or missing import type.' },
      { status: 400 }
    );
  }

  const auth = await authorizeImportAccess(req, importType);
  if (auth.errorResponse || !auth.user) {
    return auth.errorResponse!;
  }

  try {
    const logs = await getImportHistory(importType, 20);
    return NextResponse.json({ success: true, logs });
  } catch (error: any) {
    console.error(`[API /admin/imports/history GET type=${importType}] error:`, error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to load import history.' },
      { status: 500 }
    );
  }
}
