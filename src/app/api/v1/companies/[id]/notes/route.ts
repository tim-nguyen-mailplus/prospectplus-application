import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { syncRecordNoteToNetSuite } from '@/lib/netsuite-note-sync';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.id;

    if (!rawId) {
      return NextResponse.json({ success: false, message: 'Missing company/lead ID.' }, { status: 400 });
    }

    const cleanId = String(rawId || '').trim();
    const compSnap = await db.collection('companies').doc(cleanId).get();
    if (!compSnap.exists) {
      return NextResponse.json({ success: false, message: 'Company not found.' }, { status: 404 });
    }

    const leadId = compSnap.id;
    const collectionName = 'companies';
    const notesSnap = await db.collection(collectionName).doc(leadId).collection('notes').get();

    const notes = notesSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })).sort((a: any, b: any) => {
      const dateA = a.createdAt?.toDate ? a.createdAt.toDate().getTime() : (a.date ? new Date(a.date).getTime() : 0);
      const dateB = b.createdAt?.toDate ? b.createdAt.toDate().getTime() : (b.date ? new Date(b.date).getTime() : 0);
      return dateB - dateA;
    });

    return NextResponse.json({
      success: true,
      parentId: leadId,
      parentCollection: collectionName,
      count: notes.length,
      notes
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id]/notes GET] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.id;

    if (!rawId) {
      return NextResponse.json({ success: false, message: 'Missing company/lead ID.' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const content = (body.content || body.notes || body.text || '').trim();
    if (!content) {
      return NextResponse.json({ success: false, message: '"content" is required for the note.' }, { status: 400 });
    }

    const cleanId = String(rawId || '').trim();
    const compSnap = await db.collection('companies').doc(cleanId).get();
    if (!compSnap.exists) {
      return NextResponse.json({ success: false, message: `Company "${cleanId}" not found.` }, { status: 404 });
    }

    const leadId = compSnap.id;
    const collectionName = 'companies';
    const parentRef = db.collection(collectionName).doc(leadId);

    const nowISO = new Date().toISOString();
    const author = (body.author || body.authorName || 'External API').trim();
    const title = (body.title || '').trim();
    const noteType = body.type || 'Note';
    const outcome = body.outcome || null;

    const notePayload: Record<string, any> = {
      content,
      author,
      date: nowISO,
      type: noteType,
      syncedWithNetSuite: true,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp()
    };

    if (title) notePayload.title = title;
    if (outcome) notePayload.outcome = outcome;
    if (body.customId) notePayload.externalId = String(body.customId);

    const targetNoteRef = body.id 
      ? parentRef.collection('notes').doc(String(body.id)) 
      : parentRef.collection('notes').doc();

    await targetNoteRef.set(notePayload, { merge: true });

    // Sync note to NetSuite 1900 (updateCustomer)
    const userEmail = String(body.userEmail || body.authorEmail || req.headers.get('x-user-email') || '').trim() || undefined;
    await syncRecordNoteToNetSuite({
      db,
      collectionName,
      recordId: leadId,
      noteTitle: title || `Note - ${author}`,
      noteBody: content,
      userEmail,
    });

    // Update parent metadata for fast indexing & sorting
    await parentRef.update({
      lastNoteAt: nowISO,
      lastNoteAuthor: author,
      lastNoteSnippet: content.slice(0, 150),
      updatedAt: FieldValue.serverTimestamp()
    });

    // Add activity record
    await parentRef.collection('activity').add({
      type: noteType,
      date: nowISO,
      notes: title ? `[${title}] ${content}` : content,
      author,
      outcome
    });

    return NextResponse.json({
      success: true,
      id: targetNoteRef.id,
      parentId: leadId,
      parentCollection: collectionName,
      message: 'Note created successfully.',
      note: {
        id: targetNoteRef.id,
        ...notePayload
      }
    }, { status: 201 });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id]/notes POST] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
