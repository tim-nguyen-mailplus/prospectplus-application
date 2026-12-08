import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { FieldValue } from 'firebase-admin/firestore';
import { isOpenEnquiry } from '@/lib/accounts-enquiry-helper';
import type { AccountsEnquiry, SarahFollowUpOutcome } from '@/lib/accounts-enquiry-types';

export interface CsOutreachEntry {
  id: string;
  channel: 'email' | 'call' | 'note';
  timestamp: string;
  actor: string;
  actorEmail?: string;
  summary: string;
  details?: string;
  to?: string;
  cc?: string;
  subject?: string;
  templateName?: string;
  phoneNumber?: string;
  outcome?: string;
  category?: string;
}

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function findLinkedEnquiryDocs(params: {
  sourceEnquiryId?: string;
  csRequestId: string;
  leadId?: string;
}): Promise<FirebaseFirestore.DocumentSnapshot[]> {
  const matched = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  const col = adminDb.collection('accounts_enquiries');

  if (params.sourceEnquiryId) {
    const snap = await col.doc(params.sourceEnquiryId).get().catch(() => null);
    if (snap?.exists) matched.set(snap.id, snap);
  }

  if (params.csRequestId) {
    const snap = await col.where('csRequestDocId', '==', params.csRequestId).get().catch(() => null);
    snap?.docs.forEach((d) => matched.set(d.id, d));
  }

  if (matched.size === 0 && params.leadId) {
    const snap = await col.where('leadId', '==', params.leadId).get().catch(() => null);
    snap?.docs.forEach((d) => {
      const data = d.data() as Omit<AccountsEnquiry, 'id'>;
      if (isOpenEnquiry({ status: data.status })) {
        matched.set(d.id, d);
      }
    });
  }

  return Array.from(matched.values());
}

async function logToCustomerRecord(params: {
  leadId?: string;
  activityPayload: Record<string, any>;
  emailPayload?: Record<string, any>;
}) {
  if (!params.leadId) return;
  const compRef = adminDb.collection('companies').doc(params.leadId);
  const leadRef = adminDb.collection('leads').doc(params.leadId);
  const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

  const ops: Promise<any>[] = [];
  if (compSnap.exists) {
    ops.push(compRef.collection('activity').add(params.activityPayload));
    if (params.emailPayload) {
      ops.push(compRef.collection('emails').add(params.emailPayload));
    }
  }
  if (leadSnap.exists) {
    ops.push(leadRef.collection('activity').add(params.activityPayload));
    if (params.emailPayload) {
      ops.push(leadRef.collection('emails').add(params.emailPayload));
    }
  }
  await Promise.all(ops);
}

function mapCallOutcomeToSarahOutcome(outcome: string): SarahFollowUpOutcome {
  const lower = outcome.toLowerCase();
  if (lower.includes('agreed') || lower.includes('saved')) return 'accepted';
  if (lower.includes('declined') || lower.includes('cancel')) return 'declined';
  if (lower.includes('voicemail')) return 'voicemail';
  if (lower.includes('no answer')) return 'no_answer';
  return 'callback_requested';
}

export async function sendCsRequestCustomerEmail(input: {
  csRequestId: string;
  leadId?: string;
  sourceEnquiryId?: string;
  to: string[];
  cc?: string[];
  subject: string;
  html: string;
  templateId?: string;
  templateName?: string;
  campaignName?: string;
  attachments?: Array<{ name: string; url: string }>;
  actorName: string;
  actorEmail?: string;
}): Promise<{
  entry: CsOutreachEntry;
  linkedEnquiryIds: string[];
  simulated?: boolean;
}> {
  const cleanTo = input.to.map((e) => e.trim()).filter(Boolean);
  const cleanCc = (input.cc || []).map((e) => e.trim()).filter(Boolean);
  if (cleanTo.length === 0) {
    throw new Error('At least one TO email recipient is required');
  }
  if (!input.subject.trim() || !input.html.trim()) {
    throw new Error('Subject and email body are required');
  }

  const nowIso = new Date().toISOString();
  const toHeader = cleanTo.join(', ');
  const ccHeader = cleanCc.length > 0 ? cleanCc.join(', ') : undefined;
  const customFrom = input.actorEmail
    ? `${input.actorName || 'Customer Success'} <${input.actorEmail}>`
    : undefined;

  const sendRes = await sendPhysicalEmail({
    to: toHeader,
    cc: ccHeader,
    customFrom,
    subject: input.subject.trim(),
    html: input.html,
    leadId: input.leadId,
    attachments: input.attachments,
    skipTracking: true,
  });

  if (!sendRes.success) {
    throw new Error(sendRes.error || 'Failed to dispatch customer email');
  }

  const entry: CsOutreachEntry = {
    id: makeId('cs_email'),
    channel: 'email',
    timestamp: nowIso,
    actor: input.actorName,
    ...(input.actorEmail ? { actorEmail: input.actorEmail } : {}),
    summary: `Emailed ${toHeader}${input.templateName ? ` (${input.templateName})` : ''}`,
    details: input.subject.trim(),
    to: toHeader,
    ...(ccHeader ? { cc: ccHeader } : {}),
    subject: input.subject.trim(),
    ...(input.templateName ? { templateName: input.templateName } : {}),
  };

  const csRef = adminDb.collection('cs_requests').doc(input.csRequestId);
  await csRef
    .update({
      emailsSentCount: FieldValue.increment(1),
      lastEmailSentAt: nowIso,
      outreachHistory: FieldValue.arrayUnion(entry),
      updatedAt: nowIso,
    })
    .catch(() => {});

  await logToCustomerRecord({
    leadId: input.leadId,
    activityPayload: {
      type: 'Email',
      date: nowIso,
      notes: `CS Outreach Email sent to ${toHeader}${ccHeader ? ` (CC: ${ccHeader})` : ''}\nSubject: ${input.subject.trim()}${input.templateName ? `\nTemplate: ${input.templateName}` : ''}`,
      author: input.actorName,
    },
    emailPayload: {
      subject: input.subject.trim(),
      bodyHtml: input.html,
      sentAt: nowIso,
      sender: input.actorEmail || input.actorName,
      recipient: toHeader,
      ...(ccHeader ? { cc: ccHeader } : {}),
      status: sendRes.simulated ? 'simulated' : 'sent',
    },
  });

  const enquiryDocs = await findLinkedEnquiryDocs({
    sourceEnquiryId: input.sourceEnquiryId,
    csRequestId: input.csRequestId,
    leadId: input.leadId,
  });

  for (const docSnap of enquiryDocs) {
    const data = docSnap.data() as Omit<AccountsEnquiry, 'id'>;
    const existingAttempts = Array.isArray(data.sarahFollowUpAttempts) ? data.sarahFollowUpAttempts : [];
    const nextAttemptNum = Math.min(existingAttempts.length + 1, 3) as 1 | 2 | 3;

    await docSnap.ref.update({
      emailsSent: FieldValue.arrayUnion({
        id: entry.id,
        template: input.templateId ? 'cs_outreach' : 'cs_outreach',
        ...(input.templateId ? { marketingTemplateId: input.templateId } : {}),
        templateLabel: input.templateName || 'CS Outreach Email',
        campaignName: input.campaignName || 'Customer Success',
        to: toHeader,
        subject: input.subject.trim(),
        sentAt: nowIso,
        sentBy: input.actorEmail || input.actorName,
      }),
      sarahFollowUpAttempts: FieldValue.arrayUnion({
        attemptNumber: nextAttemptNum,
        attemptedAt: nowIso,
        method: 'email',
        outcome: 'callback_requested',
        notes: `Subject: ${input.subject.trim()} (To: ${toHeader})`,
        loggedBy: input.actorName,
      }),
      timeline: FieldValue.arrayUnion({
        id: makeId('tl'),
        timestamp: nowIso,
        action: `CS email sent to ${toHeader}`,
        actor: input.actorName,
        details: input.subject.trim(),
      }),
      ...(data.firstAccountsReplyAt ? {} : { firstAccountsReplyAt: nowIso }),
      updatedAt: nowIso,
    });
  }

  return {
    entry,
    linkedEnquiryIds: enquiryDocs.map((d) => d.id),
    simulated: sendRes.simulated,
  };
}

export async function logCsRequestCustomerCall(input: {
  csRequestId: string;
  leadId?: string;
  sourceEnquiryId?: string;
  phoneNumber: string;
  outcome: string;
  notes?: string;
  telephonyProvider?: string;
  actorName: string;
  actorEmail?: string;
}): Promise<{
  entry: CsOutreachEntry;
  linkedEnquiryIds: string[];
}> {
  if (!input.outcome.trim()) {
    throw new Error('Call outcome is required');
  }

  const nowIso = new Date().toISOString();
  const cleanPhone = input.phoneNumber.trim() || 'Phone Call';
  const cleanNotes = input.notes?.trim() || '';

  const entry: CsOutreachEntry = {
    id: makeId('cs_call'),
    channel: 'call',
    timestamp: nowIso,
    actor: input.actorName,
    ...(input.actorEmail ? { actorEmail: input.actorEmail } : {}),
    summary: `Called ${cleanPhone} — ${input.outcome}`,
    ...(cleanNotes ? { details: cleanNotes } : {}),
    phoneNumber: cleanPhone,
    outcome: input.outcome,
  };

  const csRef = adminDb.collection('cs_requests').doc(input.csRequestId);
  await csRef
    .update({
      callsCount: FieldValue.increment(1),
      lastCallAt: nowIso,
      outreachHistory: FieldValue.arrayUnion(entry),
      updatedAt: nowIso,
    })
    .catch(() => {});

  await logToCustomerRecord({
    leadId: input.leadId,
    activityPayload: {
      type: 'Call',
      date: nowIso,
      notes: `CS Call to ${cleanPhone} (${input.outcome})${cleanNotes ? `\nNotes: ${cleanNotes}` : ''}`,
      author: input.actorName,
    },
  });

  const enquiryDocs = await findLinkedEnquiryDocs({
    sourceEnquiryId: input.sourceEnquiryId,
    csRequestId: input.csRequestId,
    leadId: input.leadId,
  });

  const mappedOutcome = mapCallOutcomeToSarahOutcome(input.outcome);
  for (const docSnap of enquiryDocs) {
    const data = docSnap.data() as Omit<AccountsEnquiry, 'id'>;
    const existingAttempts = Array.isArray(data.sarahFollowUpAttempts) ? data.sarahFollowUpAttempts : [];
    const nextAttemptNum = Math.min(existingAttempts.length + 1, 3) as 1 | 2 | 3;

    await docSnap.ref.update({
      sarahFollowUpAttempts: FieldValue.arrayUnion({
        attemptNumber: nextAttemptNum,
        attemptedAt: nowIso,
        method: 'phone',
        outcome: mappedOutcome,
        notes: `${input.outcome}${cleanNotes ? ` — ${cleanNotes}` : ''} (${cleanPhone})`,
        loggedBy: input.actorName,
      }),
      timeline: FieldValue.arrayUnion({
        id: makeId('tl'),
        timestamp: nowIso,
        action: `CS call logged: ${input.outcome}`,
        actor: input.actorName,
        details: `${cleanPhone}${cleanNotes ? ` — ${cleanNotes}` : ''}`,
      }),
      ...(cleanNotes ? { nextStepComments: cleanNotes } : {}),
      updatedAt: nowIso,
    });
  }

  return {
    entry,
    linkedEnquiryIds: enquiryDocs.map((d) => d.id),
  };
}

export async function addCsRequestNote(input: {
  csRequestId: string;
  leadId?: string;
  sourceEnquiryId?: string;
  category?: string;
  note: string;
  actorName: string;
  actorEmail?: string;
}): Promise<{
  entry: CsOutreachEntry;
  linkedEnquiryIds: string[];
}> {
  const cleanNote = input.note.trim();
  if (!cleanNote) {
    throw new Error('Note text is required');
  }

  const nowIso = new Date().toISOString();
  const category = input.category?.trim() || 'General Note';

  const entry: CsOutreachEntry = {
    id: makeId('cs_note'),
    channel: 'note',
    timestamp: nowIso,
    actor: input.actorName,
    ...(input.actorEmail ? { actorEmail: input.actorEmail } : {}),
    summary: category,
    details: cleanNote,
    category,
  };

  const csRef = adminDb.collection('cs_requests').doc(input.csRequestId);
  await csRef
    .update({
      lastNoteAt: nowIso,
      lastNoteBy: input.actorName,
      outreachHistory: FieldValue.arrayUnion(entry),
      updatedAt: nowIso,
    })
    .catch(() => {});

  await logToCustomerRecord({
    leadId: input.leadId,
    activityPayload: {
      type: 'Note',
      date: nowIso,
      notes: `[${category}] ${cleanNote}`,
      author: input.actorName,
    },
  });

  const enquiryDocs = await findLinkedEnquiryDocs({
    sourceEnquiryId: input.sourceEnquiryId,
    csRequestId: input.csRequestId,
    leadId: input.leadId,
  });

  for (const docSnap of enquiryDocs) {
    await docSnap.ref.update({
      timeline: FieldValue.arrayUnion({
        id: makeId('tl'),
        timestamp: nowIso,
        action: `CS note added (${category})`,
        actor: input.actorName,
        details: cleanNote,
      }),
      nextStepComments: `[${category}] ${cleanNote}`,
      updatedAt: nowIso,
    });
  }

  return {
    entry,
    linkedEnquiryIds: enquiryDocs.map((d) => d.id),
  };
}
