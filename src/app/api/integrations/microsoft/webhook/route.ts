import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { classifyEmailIntent } from '@/ai/flows/classify-email-intent';
import { fetchMailboxFolderMap, MailboxFolderInfo } from '@/lib/microsoft-subscription';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  const validationToken = req.nextUrl.searchParams.get('validationToken');
  if (validationToken) {
    return new NextResponse(validationToken, {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });
  }
  return NextResponse.json({ status: 'ok' });
}

export async function POST(req: NextRequest) {
  const now = new Date().toISOString();
  let senderEmail = '';
  let subject = '';
  let emailBody = '';
  let recipientEmail = '';

  try {
    const validationToken = req.nextUrl.searchParams.get('validationToken');
    if (validationToken) {
      return new NextResponse(validationToken, {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      });
    }

    const payload = await req.json();

    // Handle simulation triggers
    if (payload.isSimulation) {
      senderEmail = payload.senderEmail || 'test-lead@domain.com';
      recipientEmail = payload.recipientEmail || 'rep@mailplus.com.au';
      subject = payload.subject || 'Simulation Email';
      emailBody = payload.body || 'This is a simulation body.';

      const result = await processEmail({
        senderEmail,
        recipientEmail,
        subject,
        body: emailBody,
        messageId: 'simulated-' + Math.random().toString(36).substring(7),
        mailboxId: payload.mailboxId,
      });

      return NextResponse.json({ success: true, ...result });
    }

    // Handle real MS Graph subscription notifications
    if (payload.value && Array.isArray(payload.value)) {
      const logs = [];

      // Fetch Active Outlook Config for credentials mapping
      const configSnap = await db.collection('outlook_integrations').doc('active_config').get();
      const activeConfig = configSnap.exists ? configSnap.data() : null;

      // Load shared_mailboxes for subscriptionId -> mailbox mapping
      const sharedMailboxesSnap = await db.collection('shared_mailboxes').get();
      const mailboxBySubId = new Map<string, { id: string; data: FirebaseFirestore.DocumentData }>();
      const mailboxById = new Map<string, { id: string; data: FirebaseFirestore.DocumentData }>();
      for (const mbDoc of sharedMailboxesSnap.docs) {
        const data = mbDoc.data();
        mailboxById.set(mbDoc.id, { id: mbDoc.id, data });
        if (data.subscriptionId) {
          mailboxBySubId.set(data.subscriptionId, { id: mbDoc.id, data });
        }
      }

      let accessToken = '';
      if (activeConfig && activeConfig.type === 'graph') {
        const { clientId, tenantId, clientSecret } = activeConfig;
        if (clientId && tenantId && clientSecret && clientSecret !== 'invalid' && clientSecret !== 'test') {
          try {
            const tokenUrl = `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`;
            const tokenBody = new URLSearchParams({
              grant_type: 'client_credentials',
              client_id: clientId,
              client_secret: clientSecret,
              scope: 'https://graph.microsoft.com/.default'
            });

            const tokenRes = await fetch(tokenUrl, {
              method: 'POST',
              headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
              body: tokenBody.toString()
            });

            if (tokenRes.ok) {
              const tokenData = await tokenRes.json();
              accessToken = tokenData.access_token;
            } else {
              const errText = await tokenRes.text();
              console.error('[Mailbox Webhook Token Error]:', errText);
            }
          } catch (tokenErr: any) {
            console.error('[Mailbox Webhook Token Exception]:', tokenErr);
          }
        }
      }

      const folderMapCache = new Map<string, Map<string, MailboxFolderInfo>>();

      for (const notification of payload.value) {
        if (notification.resource && accessToken) {
          try {
            const messageUrl = `https://graph.microsoft.com/v1.0/${notification.resource}`;
            const messageRes = await fetch(messageUrl, {
              headers: {
                'Authorization': `Bearer ${accessToken}`,
                'Accept': 'application/json'
              }
            });

            if (messageRes.ok) {
              const message = await messageRes.json();
              senderEmail = message.sender?.emailAddress?.address || message.from?.emailAddress?.address || '';
              const senderName = message.sender?.emailAddress?.name || message.from?.emailAddress?.name || '';
              subject = message.subject || '';
              emailBody = message.body?.content || message.bodyPreview || '';
              const bodyPreview = message.bodyPreview || '';
              const messageId = message.id || notification.resourceData?.id || notification.subscriptionId;

              // Resolve receiving shared mailbox
              let matchedMailbox = notification.subscriptionId ? mailboxBySubId.get(notification.subscriptionId) : undefined;
              if (!matchedMailbox && typeof notification.clientState === 'string' && notification.clientState.startsWith('prospectplus-shared-mailbox:')) {
                const mbId = notification.clientState.replace('prospectplus-shared-mailbox:', '');
                matchedMailbox = mailboxById.get(mbId);
              }

              recipientEmail =
                matchedMailbox?.data?.email ||
                message.toRecipients?.[0]?.emailAddress?.address ||
                activeConfig?.senderEmail ||
                'campaigns@mailplus.com.au';

              // Resolve Outlook folder name & skip noise folders (Deleted, Drafts, Junk)
              let folderName = 'Inbox';
              const folderId = message.parentFolderId;
              const graphId = matchedMailbox?.data?.graphUserId || matchedMailbox?.data?.email;
              if (graphId && folderId) {
                let fMap = folderMapCache.get(graphId);
                if (!fMap) {
                  fMap = await fetchMailboxFolderMap(graphId, accessToken);
                  folderMapCache.set(graphId, fMap);
                }
                const fInfo = fMap.get(folderId);
                if (fInfo?.ignored) {
                  continue;
                }
                if (fInfo?.displayName) {
                  folderName = fInfo.displayName;
                }
              }

              if (senderEmail) {
                const result = await processEmail({
                  senderEmail,
                  senderName,
                  recipientEmail,
                  subject,
                  body: emailBody,
                  bodyPreview,
                  messageId,
                  conversationId: message.conversationId,
                  internetMessageId: message.internetMessageId,
                  mailboxId: matchedMailbox?.id,
                  mailboxDisplayName: matchedMailbox?.data?.displayName,
                  mailboxPlaybook: matchedMailbox?.data?.playbookContext,
                  folderId,
                  folderName,
                });
                logs.push(result);
              }
            } else {
              const errText = await messageRes.text();
              console.error(`[Mailbox Webhook Fetch Error]: Failed to fetch message details for ${notification.resource}. Response: ${errText}`);
              await db.collection('mailbox_automation_logs').add({
                timestamp: now,
                senderEmail: 'system',
                subject: 'Failed fetching message details',
                status: 'error',
                error: `HTTP error fetching from MS Graph: ${errText}`,
              });
            }
          } catch (notifErr: any) {
            console.error('[Mailbox Webhook Notification Exception]:', notifErr);
            await db.collection('mailbox_automation_logs').add({
              timestamp: now,
              senderEmail: 'system',
              subject: 'Exception fetching message details',
              status: 'error',
              error: notifErr.message || String(notifErr),
            });
          }
        } else if (!accessToken && activeConfig?.type === 'graph') {
          // Token is missing but graph is configured
          await db.collection('mailbox_automation_logs').add({
            timestamp: now,
            senderEmail: 'system',
            subject: 'Authorization Failed',
            status: 'error',
            error: 'Unable to authenticate with Microsoft Graph API using stored Entra ID credentials.',
          });
        }
      }
      return NextResponse.json({ success: true, processed: logs.length });
    }

    return NextResponse.json({ success: false, message: 'Invalid payload' }, { status: 400 });
  } catch (error: any) {
    console.error('[Mailbox Webhook Error]:', error);

    // Store error log in Firestore for transparency
    await db.collection('mailbox_automation_logs').add({
      timestamp: now,
      senderEmail: senderEmail || 'unknown',
      subject: subject || 'unknown',
      status: 'error',
      error: error.message || String(error),
    });

    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}

interface ProcessEmailParams {
  senderEmail: string;
  senderName?: string;
  recipientEmail: string;
  subject: string;
  body: string;
  bodyPreview?: string;
  messageId: string;
  conversationId?: string;
  internetMessageId?: string;
  mailboxId?: string;
  mailboxDisplayName?: string;
  mailboxPlaybook?: string;
  folderId?: string;
  folderName?: string;
}

async function processEmail({
  senderEmail,
  senderName,
  recipientEmail,
  subject,
  body,
  bodyPreview,
  messageId,
  conversationId,
  internetMessageId,
  mailboxId,
  mailboxDisplayName,
  mailboxPlaybook,
  folderId,
  folderName,
}: ProcessEmailParams) {
  const now = new Date().toISOString();
  const searchEmail = senderEmail.toLowerCase().trim();

  // Deduplicate if this Graph messageId was already synced
  if (mailboxId && messageId) {
    const dupSnap = await db
      .collection('shared_mailbox_messages')
      .where('mailboxId', '==', mailboxId)
      .where('graphMessageId', '==', messageId)
      .limit(1)
      .get();
    if (!dupSnap.empty) {
      return { status: 'duplicate', sharedMessageId: dupSnap.docs[0].id };
    }
  }

  // 1. Locate Lead Contact, Company, or Franchisee by Email
  let leadRef: FirebaseFirestore.DocumentReference | null = null;
  let leadData: FirebaseFirestore.DocumentData | null = null;
  let leadId: string | undefined;
  let companyId: string | undefined;
  let franchiseeId: string | undefined;
  let companyName = '';
  let leadName = '';
  let matchedEntityType: 'lead' | 'company' | 'franchisee' | 'unknown' = 'unknown';

  const contactsSnap = await db.collectionGroup('contacts').where('email', '==', searchEmail).limit(5).get();
  for (const cDoc of contactsSnap.docs) {
    const parentRef = cDoc.ref.parent.parent;
    if (!parentRef) continue;
    const parentCollection = parentRef.parent.id;
    const parentSnap = await parentRef.get();
    if (!parentSnap.exists) continue;
    const pData = parentSnap.data()!;
    if (parentCollection === 'leads' && !leadRef) {
      leadRef = parentRef;
      leadData = pData;
      leadId = parentSnap.id;
      companyId = pData.companyId || companyId;
      companyName = pData.companyName || companyName;
      leadName = cDoc.data().name || pData.displayName || pData.firstName || '';
      matchedEntityType = 'lead';
    } else if (parentCollection === 'companies' && !companyId) {
      companyId = parentSnap.id;
      companyName = pData.companyName || pData.name || companyName;
      if (matchedEntityType === 'unknown') matchedEntityType = 'company';
    }
  }

  // Fallback company lookup by customerServiceEmail / email
  if (!companyId) {
    const compSnap = await db.collection('companies').where('customerServiceEmail', '==', searchEmail).limit(1).get();
    if (!compSnap.empty) {
      companyId = compSnap.docs[0].id;
      companyName = compSnap.docs[0].data().companyName || compSnap.docs[0].data().name || companyName;
      if (matchedEntityType === 'unknown') matchedEntityType = 'company';
    }
  }

  // Fallback franchisee lookup
  if (matchedEntityType === 'unknown') {
    const franSnap = await db.collection('franchisees').where('email', '==', searchEmail).limit(1).get();
    if (!franSnap.empty) {
      franchiseeId = franSnap.docs[0].id;
      companyName = franSnap.docs[0].data().name || franSnap.docs[0].data().companyName || '';
      matchedEntityType = 'franchisee';
    }
  }

  // If this is a legacy single-mailbox trigger with no shared mailboxId and no CRM match, preserve ignored filter
  if (!mailboxId && !leadRef && !companyId && !franchiseeId) {
    await db.collection('mailbox_automation_logs').add({
      timestamp: now,
      senderEmail,
      subject,
      status: 'ignored',
      reason: 'No matching lead contact email address in CRM.',
    });
    return { status: 'ignored', reason: 'Email does not match any CRM contacts' };
  }

  // 2. Mirror email to Lead / Company subcollections if matched
  let addedDocRef: FirebaseFirestore.DocumentReference | null = null;
  if (leadId) {
    addedDocRef = await db.collection('leads').doc(leadId).collection('emails').add({
      id: messageId,
      subject,
      bodyHtml: body,
      sentAt: now,
      sender: senderEmail,
      recipient: recipientEmail,
      status: 'received',
    });
  }

  let companyDocRef: FirebaseFirestore.DocumentReference | null = null;
  const targetCompanyId = leadData?.companyId || companyId;
  if (targetCompanyId) {
    companyDocRef = await db.collection('companies').doc(targetCompanyId).collection('emails').add({
      id: messageId,
      subject,
      bodyHtml: body,
      sentAt: now,
      sender: senderEmail,
      recipient: recipientEmail,
      status: 'received',
    });
  }

  let parentDocRef: FirebaseFirestore.DocumentReference | null = null;
  if (leadData?.parentLeadId) {
    parentDocRef = await db.collection('leads').doc(leadData.parentLeadId).collection('emails').add({
      id: messageId,
      subject,
      bodyHtml: body,
      sentAt: now,
      sender: senderEmail,
      recipient: recipientEmail,
      status: 'received',
    });
  }

  // 3. Run Genkit AI intent + triage classification
  const crmContext = matchedEntityType !== 'unknown'
    ? `Matched ${matchedEntityType.toUpperCase()}: ${companyName || leadName || searchEmail}${leadData?.status ? ` (Lead Status: ${leadData.status})` : ''}`
    : 'No existing CRM record matched.';

  const plainBody = body.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 4000);
  const classification = await classifyEmailIntent({
    senderEmail,
    recipientEmail,
    mailboxContext: mailboxPlaybook || mailboxDisplayName || recipientEmail,
    crmContext,
    subject,
    body: plainBody,
  });

  const {
    intent,
    category,
    urgency,
    sentiment,
    keyQuestions,
    suggestedAction,
    reasoning,
    suggestedStatus,
  } = classification;

  // 4. Update classification metadata on mirrored CRM email docs
  const classMeta = { intent, category, urgency, sentiment, keyQuestions, suggestedAction, reasoning, suggestedStatus };
  if (addedDocRef) await addedDocRef.update(classMeta);
  if (companyDocRef) await companyDocRef.update(classMeta);
  if (parentDocRef) await parentDocRef.update(classMeta);

  // 5. Save to shared_mailbox_messages for unified Shared Mailbox UI
  const sharedMsgRef = await db.collection('shared_mailbox_messages').add({
    mailboxId: mailboxId || 'default',
    mailboxEmail: recipientEmail.toLowerCase(),
    mailboxDisplayName: mailboxDisplayName || recipientEmail,
    direction: 'inbound',
    senderEmail,
    senderName: senderName || leadName || '',
    recipientEmail: recipientEmail.toLowerCase(),
    subject: subject || '(No Subject)',
    bodyHtml: body,
    bodyPreview: bodyPreview || plainBody.slice(0, 200),
    receivedAt: now,
    folderId: folderId || null,
    folderName: folderName || 'Inbox',
    conversationId: conversationId || null,
    internetMessageId: internetMessageId || null,
    graphMessageId: messageId,
    status: 'open',
    leadId: leadId || null,
    companyId: targetCompanyId || null,
    franchiseeId: franchiseeId || null,
    companyName: companyName || null,
    leadName: leadName || null,
    matchedEntityType,
    ...classMeta,
  });

  // 6. Perform CRM transitions if linked to a Lead
  if (leadRef && leadId && leadData) {
    if (intent === 'Unsubscribe Request') {
      await db.collection('marketing_suppression_list').doc(searchEmail).set({
        email: searchEmail,
        unsubscribedAt: now,
        campaignId: 'incoming-webhook-auto',
        leadId,
        companyName: leadData.companyName || 'Unknown Company',
        leadName: leadName || 'Unknown Contact',
      });

      const childContactsSnap = await db.collection('leads').doc(leadId).collection('contacts').get();
      for (const cDoc of childContactsSnap.docs) {
        if (cDoc.data().email?.toLowerCase() === searchEmail) {
          await cDoc.ref.update({ sendEmail: 'no', optedOut: true });
        }
      }

      await db.collection('leads').doc(leadId).collection('activity').add({
        type: 'Update',
        date: now,
        notes: `AI-detected Unsubscribe Request: Automatically opted out and routed to Suppression List. Reasoning: ${reasoning}`,
        author: 'AI Mailbox Assistant',
      });

      await leadRef.update({ status: 'Unqualified' });
    } else if (intent === 'Objection/Follow-up') {
      await leadRef.update({ status: suggestedStatus });
      await db.collection('leads').doc(leadId).collection('activity').add({
        type: 'Update',
        date: now,
        notes: `AI-detected Objection/Follow-up: Status set to '${suggestedStatus}'. Reasoning: ${reasoning}`,
        author: 'AI Mailbox Assistant',
      });
    } else {
      if (intent === 'Interested') {
        await leadRef.update({ status: suggestedStatus });
      }
      await db.collection('leads').doc(leadId).collection('activity').add({
        type: 'Email',
        date: now,
        notes: `Received email in ${recipientEmail} [${category} / ${urgency}]: ${suggestedAction}. Reasoning: ${reasoning}`,
        author: 'AI Mailbox Assistant',
      });
    }
  }

  // 7. Store final success execution log
  await db.collection('mailbox_automation_logs').add({
    timestamp: now,
    mailboxEmail: recipientEmail,
    senderEmail,
    subject,
    intent,
    category,
    urgency,
    sentiment,
    reasoning,
    suggestedStatus,
    leadId: leadId || null,
    sharedMessageId: sharedMsgRef.id,
    status: 'success',
  });

  return {
    status: 'success',
    sharedMessageId: sharedMsgRef.id,
    intent,
    category,
    urgency,
    sentiment,
    keyQuestions,
    suggestedAction,
    reasoning,
    suggestedStatus,
    leadId,
  };
}
