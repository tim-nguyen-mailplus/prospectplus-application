import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { classifyEmailIntent } from '@/ai/flows/classify-email-intent';

const db = getFirestore(adminApp);

export interface IngestSharedMessageInput {
  mailboxId: string;
  mailboxEmail: string;
  mailboxDisplayName?: string;
  mailboxPlaybook?: string;
  graphMessageId: string;
  internetMessageId?: string;
  conversationId?: string;
  senderEmail: string;
  senderName?: string;
  recipientEmail: string;
  subject: string;
  bodyHtml: string;
  bodyPreview?: string;
  receivedAt: string;
  folderId?: string;
  folderName?: string;
  direction?: 'inbound' | 'outbound';
}

function cleanPlainText(htmlOrText: string): string {
  return htmlOrText
    .replace(/<head[\s\S]*?<\/head>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Deduplicates by graphMessageId, matches CRM entities (lead/company/franchisee),
 * classifies inbound messages with Gemini, and persists into shared_mailbox_messages.
 */
export async function ingestSharedMailboxMessage(input: IngestSharedMessageInput): Promise<{
  status: 'created' | 'duplicate';
  sharedMessageId?: string;
}> {
  const {
    mailboxId,
    mailboxEmail,
    mailboxDisplayName,
    mailboxPlaybook,
    graphMessageId,
    internetMessageId,
    conversationId,
    senderEmail,
    senderName,
    recipientEmail,
    subject,
    bodyHtml,
    bodyPreview,
    receivedAt,
    folderId,
    folderName,
  } = input;

  // Deduplicate on mailboxId + graphMessageId
  if (graphMessageId) {
    const existingSnap = await db
      .collection('shared_mailbox_messages')
      .where('mailboxId', '==', mailboxId)
      .where('graphMessageId', '==', graphMessageId)
      .limit(1)
      .get();
    if (!existingSnap.empty) {
      return { status: 'duplicate', sharedMessageId: existingSnap.docs[0].id };
    }
  }

  const cleanSender = senderEmail.toLowerCase().trim();
  const cleanMailbox = mailboxEmail.toLowerCase().trim();
  const direction: 'inbound' | 'outbound' =
    input.direction || (cleanSender === cleanMailbox ? 'outbound' : 'inbound');

  // Match CRM entity using the external party's email
  const lookupEmail = direction === 'outbound' ? recipientEmail.toLowerCase().trim() : cleanSender;
  let leadId: string | undefined;
  let companyId: string | undefined;
  let franchiseeId: string | undefined;
  let companyName = '';
  let leadName = '';
  let leadStatus = '';
  let matchedEntityType: 'lead' | 'company' | 'franchisee' | 'unknown' = 'unknown';

  if (lookupEmail) {
    const contactsSnap = await db
      .collectionGroup('contacts')
      .where('email', '==', lookupEmail)
      .limit(5)
      .get();

    for (const cDoc of contactsSnap.docs) {
      const parentRef = cDoc.ref.parent.parent;
      if (!parentRef) continue;
      const parentCollection = parentRef.parent.id;
      const parentSnap = await parentRef.get();
      if (!parentSnap.exists) continue;
      const pData = parentSnap.data()!;
      if (parentCollection === 'leads' && !leadId) {
        leadId = parentSnap.id;
        companyId = pData.companyId || companyId;
        companyName = pData.companyName || companyName;
        leadName = cDoc.data().name || pData.displayName || pData.firstName || '';
        leadStatus = pData.status || '';
        matchedEntityType = 'lead';
      } else if (parentCollection === 'companies' && !companyId) {
        companyId = parentSnap.id;
        companyName = pData.companyName || pData.name || companyName;
        if (matchedEntityType === 'unknown') matchedEntityType = 'company';
      }
    }

    if (!companyId) {
      const compSnap = await db
        .collection('companies')
        .where('customerServiceEmail', '==', lookupEmail)
        .limit(1)
        .get();
      if (!compSnap.empty) {
        companyId = compSnap.docs[0].id;
        companyName = compSnap.docs[0].data().companyName || compSnap.docs[0].data().name || '';
        if (matchedEntityType === 'unknown') matchedEntityType = 'company';
      }
    }

    if (matchedEntityType === 'unknown') {
      const franSnap = await db
        .collection('franchisees')
        .where('email', '==', lookupEmail)
        .limit(1)
        .get();
      if (!franSnap.empty) {
        franchiseeId = franSnap.docs[0].id;
        companyName = franSnap.docs[0].data().name || franSnap.docs[0].data().companyName || '';
        matchedEntityType = 'franchisee';
      }
    }
  }

  const plainText = cleanPlainText(bodyHtml);
  const cleanPreviewText = bodyPreview ? cleanPlainText(bodyPreview) : plainText.slice(0, 200);

  let classMeta: Record<string, any> = {};
  if (direction === 'inbound') {
    const crmContext =
      matchedEntityType !== 'unknown'
        ? `Matched ${matchedEntityType.toUpperCase()}: ${companyName || leadName || lookupEmail}${leadStatus ? ` (Lead Status: ${leadStatus})` : ''}`
        : 'No existing CRM record matched.';

    try {
      const classification = await classifyEmailIntent({
        senderEmail: cleanSender,
        recipientEmail: cleanMailbox,
        mailboxContext: mailboxPlaybook || mailboxDisplayName || cleanMailbox,
        crmContext,
        subject: subject || '(No Subject)',
        body: plainText.slice(0, 4000),
      });
      classMeta = { ...classification };
    } catch (aiErr) {
      console.warn('[ingestSharedMailboxMessage] AI classification skipped:', aiErr);
    }
  }

  const docRef = await db.collection('shared_mailbox_messages').add({
    mailboxId,
    mailboxEmail: cleanMailbox,
    mailboxDisplayName: mailboxDisplayName || cleanMailbox,
    direction,
    senderEmail: cleanSender,
    senderName: senderName || leadName || '',
    recipientEmail: recipientEmail.toLowerCase().trim(),
    subject: subject || '(No Subject)',
    bodyHtml,
    bodyPreview: cleanPreviewText,
    receivedAt: receivedAt || new Date().toISOString(),
    folderId: folderId || null,
    folderName: folderName || 'Inbox',
    conversationId: conversationId || null,
    internetMessageId: internetMessageId || null,
    graphMessageId,
    status: direction === 'outbound' ? 'replied' : 'open',
    leadId: leadId || null,
    companyId: companyId || null,
    franchiseeId: franchiseeId || null,
    companyName: companyName || null,
    leadName: leadName || null,
    matchedEntityType,
    ...classMeta,
  });

  return { status: 'created', sharedMessageId: docRef.id };
}
