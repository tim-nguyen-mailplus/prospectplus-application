import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import { canAccessAskProspectPlus } from '@/lib/lead-permissions';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { recordDebtCallNote } from '@/lib/debt-management-server';
import { DebtCallOutcome } from '@/lib/debt-management-types';
import { AskActionType } from '@/lib/ask/query-spec';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const VALID_DEBT_OUTCOMES: DebtCallOutcome[] = [
  'Spoke - Payment Promised',
  'Spoke - Payment Disputed',
  'Spoke - Customer Hardship',
  'Left Voicemail',
  'Sent Email / SMS',
  'No Answer',
  'Contact Left / Wrong Number',
  'Escalated to CS',
  'Fee Concession Applied',
  'General Note',
];

export async function POST(request: NextRequest) {
  try {
    const authHeader = request.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.substring(7);
    let decoded;
    try {
      decoded = await getAuth(adminApp).verifyIdToken(idToken);
    } catch {
      return NextResponse.json({ error: 'Invalid token' }, { status: 401 });
    }

    const uid = decoded.uid;
    const userDoc = await db.collection('users').doc(uid).get();
    const userData = userDoc.data() || {};
    const isSuperAdmin = SUPER_ADMIN_UIDS.includes(uid) || Boolean(userData.isSuperAdmin);
    if (!canAccessAskProspectPlus({ uid, ...userData } as any, isSuperAdmin)) {
      return NextResponse.json(
        { error: 'Forbidden: Ask Prospect+ is not available for Franchisee accounts.' },
        { status: 403 }
      );
    }

    const authorName =
      userData.displayName || userData.name || userData.email || 'Ask Prospect+ Assistant';
    const authorEmail = userData.email || decoded.email || '';

    const body = await request.json();
    const {
      actionType,
      targetCollection,
      targetId,
      targetName,
      note,
      outcome,
      promiseToPayDate,
      nextCallbackDate,
      promisedAmount,
      taskTitle,
      dueDate,
    } = body as {
      actionType: AskActionType;
      targetCollection: 'companies' | 'leads' | 'cs_requests';
      targetId: string;
      targetName?: string;
      note?: string;
      outcome?: string;
      promiseToPayDate?: string;
      nextCallbackDate?: string;
      promisedAmount?: number;
      taskTitle?: string;
      dueDate?: string;
    };

    if (!actionType || !targetId) {
      return NextResponse.json(
        { error: 'Missing actionType or targetId.' },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();

    if (actionType === 'add_debt_note') {
      if (!note?.trim()) {
        return NextResponse.json({ error: 'Note text is required.' }, { status: 400 });
      }
      const safeOutcome: DebtCallOutcome = VALID_DEBT_OUTCOMES.includes(
        outcome as DebtCallOutcome
      )
        ? (outcome as DebtCallOutcome)
        : 'General Note';

      const createdNote = await recordDebtCallNote(
        db,
        {
          action: 'log_call_note',
          companyId: targetId,
          note: note.trim(),
          outcome: safeOutcome,
          promiseToPayDate: promiseToPayDate || undefined,
          nextCallbackDate: nextCallbackDate || undefined,
          promisedAmount:
            promisedAmount !== undefined && promisedAmount !== null && !Number.isNaN(Number(promisedAmount))
              ? Number(promisedAmount)
              : undefined,
        },
        { uid, name: authorName, email: authorEmail }
      );

      return NextResponse.json({
        success: true,
        message: `Debt Management note logged for ${targetName || targetId}.`,
        recordUrl: `/admin/debt-management/${encodeURIComponent(targetId)}`,
        createdNote,
      });
    }

    if (actionType === 'add_cs_request_note') {
      if (!note?.trim()) {
        return NextResponse.json({ error: 'Note text is required.' }, { status: 400 });
      }

      let reqRef = db.collection('cs_requests').doc(targetId);
      let reqSnap = await reqRef.get();
      if (!reqSnap.exists) {
        reqRef = db.collection('cancellations').doc(targetId);
        reqSnap = await reqRef.get();
      }
      if (!reqSnap.exists) {
        return NextResponse.json({ error: 'CS Request not found.' }, { status: 404 });
      }

      const reqData = reqSnap.data() || {};
      const sydneyStamp = new Date().toLocaleString('en-AU', {
        timeZone: 'Australia/Sydney',
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const formattedEntry = `[${sydneyStamp} — ${authorName}]: ${note.trim()}`;
      const existingNotes = String(reqData.notes || reqData.cancellationNotes || '').trim();
      const updatedNotes = existingNotes
        ? `${existingNotes}\n${formattedEntry}`
        : formattedEntry;

      await reqRef.update({
        notes: updatedNotes,
        updatedAt: FieldValue.serverTimestamp(),
        lastNoteBy: authorName,
        lastNoteAt: nowIso,
      });

      await reqRef.collection('notes').add({
        content: note.trim(),
        author: authorName,
        authorUid: uid,
        authorEmail,
        date: nowIso,
        source: 'Ask Prospect+ AI',
        createdAt: FieldValue.serverTimestamp(),
      });

      // Mirror to linked lead/company timeline if available
      const linkedLeadId = reqData.leadId ? String(reqData.leadId) : '';
      if (linkedLeadId) {
        const mirrorTasks: Promise<any>[] = [
          db.collection('leads').doc(linkedLeadId).collection('notes').add({
            content: `[CS Request #${targetId}] ${note.trim()}`,
            author: authorName,
            date: nowIso,
            source: 'Ask Prospect+ AI',
            csRequestId: targetId,
          }),
          db.collection('leads').doc(linkedLeadId).collection('activity').add({
            type: 'Update',
            date: nowIso,
            author: authorName,
            notes: `CS Request note added via Ask Prospect+ (#${targetId}): ${note.trim()}`,
            leadId: linkedLeadId,
          }),
        ];

        const companySnap = await db.collection('companies').doc(linkedLeadId).get().catch(() => null);
        if (companySnap?.exists) {
          mirrorTasks.push(
            db.collection('companies').doc(linkedLeadId).collection('notes').add({
              content: `[CS Request #${targetId}] ${note.trim()}`,
              author: authorName,
              date: nowIso,
              source: 'Ask Prospect+ AI',
              csRequestId: targetId,
            })
          );
        }
        await Promise.allSettled(mirrorTasks);
      }

      return NextResponse.json({
        success: true,
        message: `CS Request note added for ${targetName || reqData.companyName || targetId}.`,
        recordUrl: `/customer-success/requests/${encodeURIComponent(targetId)}`,
      });
    }

    if (actionType === 'add_record_note') {
      if (!note?.trim()) {
        return NextResponse.json({ error: 'Note text is required.' }, { status: 400 });
      }
      const col = targetCollection === 'companies' ? 'companies' : 'leads';
      const docRef = db.collection(col).doc(targetId);

      await Promise.all([
        docRef.collection('notes').add({
          content: note.trim(),
          author: authorName,
          authorUid: uid,
          date: nowIso,
          source: 'Ask Prospect+ AI',
          createdAt: FieldValue.serverTimestamp(),
        }),
        docRef.collection('activity').add({
          type: 'Update',
          date: nowIso,
          author: authorName,
          notes: `Note added via Ask Prospect+: ${note.trim()}`,
          ...(col === 'leads' ? { leadId: targetId } : { companyId: targetId }),
        }),
      ]);

      return NextResponse.json({
        success: true,
        message: `Note saved to ${col === 'companies' ? 'Company' : 'Lead'} ${targetName || targetId}.`,
        recordUrl: `/${col}/${encodeURIComponent(targetId)}`,
      });
    }

    if (actionType === 'create_task') {
      const title = (taskTitle || note || '').trim();
      if (!title) {
        return NextResponse.json({ error: 'Task title is required.' }, { status: 400 });
      }
      const dueIso = dueDate
        ? new Date(dueDate).toISOString()
        : new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

      const taskRef = db.collection('tasks').doc();
      const newTask = {
        id: taskRef.id,
        title,
        dueDate: dueIso,
        isCompleted: false,
        createdAt: nowIso,
        author: authorName,
        dialerAssigned: uid,
        ...(targetCollection === 'leads' ? { leadId: targetId } : { companyId: targetId }),
        ...(targetName ? { companyName: targetName } : {}),
        ...(note ? { notes: note.trim() } : {}),
        source: 'Ask Prospect+ AI',
      };

      await taskRef.set(newTask);
      if (targetCollection === 'leads') {
        await Promise.allSettled([
          db.collection('leads').doc(targetId).collection('tasks').doc(taskRef.id).set(newTask),
          db.collection('leads').doc(targetId).collection('activity').add({
            type: 'Update',
            date: nowIso,
            author: authorName,
            notes: `Created follow-up task via Ask Prospect+: "${title}" (Due: ${dueIso.slice(0, 10)})`,
            leadId: targetId,
          }),
        ]);
      }

      return NextResponse.json({
        success: true,
        message: `Follow-up task "${title}" created for ${targetName || targetId}.`,
        task: newTask,
      });
    }

    return NextResponse.json({ error: 'Unsupported actionType.' }, { status: 400 });
  } catch (err: any) {
    console.error('Error in POST /api/ask/action:', err);
    return NextResponse.json(
      { error: err?.message || 'Failed to execute CRM action.' },
      { status: 500 }
    );
  }
}
