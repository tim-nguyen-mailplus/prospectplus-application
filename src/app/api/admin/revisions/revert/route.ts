import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { revertDocumentRevision } from '@/lib/document-revision-server';

export const dynamic = 'force-dynamic';

const RevertSchema = z.object({
  collection: z.enum(['companies', 'leads']).optional().default('companies'),
  docId: z.string().trim().min(1, 'docId is required'),
  revisionId: z.string().trim().min(1, 'revisionId is required'),
  fields: z.array(z.string().trim().min(1)).optional(),
});

/**
 * POST /api/admin/revisions/revert
 * Reverts a company or lead document (full snapshot or selected fields) back to a recorded revision.
 */
export async function POST(req: NextRequest) {
  const auth = await requireAdminOrSuperAdmin(req);
  if (auth.errorResponse) {
    return auth.errorResponse;
  }

  try {
    const body = await req.json().catch(() => null);
    const parsed = RevertSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || 'Invalid request payload' },
        { status: 400 }
      );
    }

    const actor =
      auth.user?.email ||
      auth.user?.uid ||
      'Admin User';

    const result = await revertDocumentRevision({
      collection: parsed.data.collection,
      docId: parsed.data.docId,
      revisionId: parsed.data.revisionId,
      fields: parsed.data.fields,
      actor,
    });

    return NextResponse.json({
      success: true,
      collection: parsed.data.collection,
      docId: parsed.data.docId,
      revisionId: parsed.data.revisionId,
      ...result,
    });
  } catch (error: any) {
    console.error('[POST /api/admin/revisions/revert] error:', error);
    const status = /not found/i.test(String(error?.message || '')) ? 404 : 500;
    return NextResponse.json(
      { success: false, message: error?.message || 'Internal Server Error' },
      { status }
    );
  }
}
