import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; noteId: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.id;
    const noteId = resolvedParams.noteId;

    if (!rawId || !noteId) {
      return NextResponse.json({ success: false, message: 'Missing parent id or noteId.' }, { status: 400 });
    }

    const cleanId = String(rawId || '').trim();
    const compSnap = await db.collection('companies').doc(cleanId).get();
    if (!compSnap.exists) {
      return NextResponse.json({ success: false, message: `Company "${cleanId}" not found.` }, { status: 404 });
    }

    const leadId = compSnap.id;
    const collectionName = 'companies';
    const noteRef = db.collection(collectionName).doc(leadId).collection('notes').doc(noteId);
    const noteSnap = await noteRef.get();

    if (!noteSnap.exists) {
      return NextResponse.json({ success: false, message: `Note "${noteId}" not found.` }, { status: 404 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const updatePayload: Record<string, any> = {
      updatedAt: FieldValue.serverTimestamp()
    };

    if (body.content !== undefined) updatePayload.content = String(body.content).trim();
    if (body.title !== undefined) updatePayload.title = String(body.title).trim();
    if (body.outcome !== undefined) updatePayload.outcome = body.outcome;
    if (body.type !== undefined) updatePayload.type = body.type;
    if (body.author !== undefined) updatePayload.lastEditedBy = body.author;

    await noteRef.update(updatePayload);

    return NextResponse.json({
      success: true,
      id: noteId,
      parentId: leadId,
      message: 'Note updated successfully.'
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id]/notes/[noteId] PATCH] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string; noteId: string }> }
) {
  return PATCH(req, context);
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string; noteId: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.id;
    const noteId = resolvedParams.noteId;

    if (!rawId || !noteId) {
      return NextResponse.json({ success: false, message: 'Missing parent id or noteId.' }, { status: 400 });
    }

    const cleanId = String(rawId || '').trim();
    const compSnap = await db.collection('companies').doc(cleanId).get();
    if (!compSnap.exists) {
      return NextResponse.json({ success: false, message: `Company "${cleanId}" not found.` }, { status: 404 });
    }

    const leadId = compSnap.id;
    const collectionName = 'companies';
    const noteRef = db.collection(collectionName).doc(leadId).collection('notes').doc(noteId);
    const noteSnap = await noteRef.get();

    if (!noteSnap.exists) {
      return NextResponse.json({ success: false, message: `Note "${noteId}" not found.` }, { status: 404 });
    }

    await noteRef.delete();

    return NextResponse.json({
      success: true,
      id: noteId,
      parentId: leadId,
      message: 'Note deleted successfully.'
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id]/notes/[noteId] DELETE] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
