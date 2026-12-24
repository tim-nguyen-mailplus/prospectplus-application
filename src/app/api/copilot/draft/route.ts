import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { generateEmailDraft } from '@/ai/flows/generate-email-draft';

const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  try {
    const { leadId, messageId, customInstruction } = await req.json();
    if (!leadId && !messageId) {
      return NextResponse.json({ success: false, error: 'Missing leadId or messageId' }, { status: 400 });
    }

    let resolvedLeadId = leadId;
    let resolvedCompanyId: string | undefined;
    let resolvedFranchiseeId: string | undefined;
    let mailboxPlaybook = 'General MailPlus Mailbox';
    let classificationSummary = '';
    let emailHistory = 'No previous email exchanges recorded.';

    // If messageId is provided, load from shared_mailbox_messages
    if (messageId) {
      const msgSnap = await db.collection('shared_mailbox_messages').doc(messageId).get();
      if (!msgSnap.exists) {
        return NextResponse.json({ success: false, error: 'Mailbox message not found' }, { status: 404 });
      }
      const msg = msgSnap.data()!;
      resolvedLeadId = resolvedLeadId || msg.leadId;
      resolvedCompanyId = msg.companyId;
      resolvedFranchiseeId = msg.franchiseeId;

      if (msg.mailboxId) {
        const mbSnap = await db.collection('shared_mailboxes').doc(msg.mailboxId).get();
        if (mbSnap.exists) {
          const mb = mbSnap.data()!;
          mailboxPlaybook = `Mailbox: ${mb.displayName || mb.email} (${mb.email})${mb.department ? `\nDepartment: ${mb.department}` : ''}${mb.playbookContext ? `\nPlaybook: ${mb.playbookContext}` : ''}`;
        }
      }

      const keyQuestionsList = Array.isArray(msg.keyQuestions) && msg.keyQuestions.length > 0
        ? msg.keyQuestions.map((q: string, i: number) => `  ${i + 1}. ${q}`).join('\n')
        : '  None explicitly extracted.';
      classificationSummary = `Category: ${msg.category || msg.intent || 'Other'} | Urgency: ${msg.urgency || 'Medium'} | Sentiment: ${msg.sentiment || 'Neutral'}
Suggested Action: ${msg.suggestedAction || 'Reply helpfully.'}
Key Questions to Answer:
${keyQuestionsList}`;

      // Load thread history by conversationId if available, otherwise just this message
      if (msg.conversationId && msg.mailboxId) {
        const threadSnap = await db
          .collection('shared_mailbox_messages')
          .where('mailboxId', '==', msg.mailboxId)
          .where('conversationId', '==', msg.conversationId)
          .limit(10)
          .get();

        if (!threadSnap.empty) {
          const sorted = threadSnap.docs
            .map((d) => d.data())
            .sort((a, b) => new Date(a.receivedAt).getTime() - new Date(b.receivedAt).getTime());
          emailHistory = sorted
            .map((m) => `From: ${m.senderEmail} | To: ${m.recipientEmail} | Date: ${m.receivedAt}\nSubject: ${m.subject}\nBody: ${(m.bodyHtml || '').replace(/<[^>]*>/g, ' ').slice(0, 1500)}\n---`)
            .join('\n');
        }
      } else {
        emailHistory = `From: ${msg.senderEmail} | To: ${msg.recipientEmail} | Date: ${msg.receivedAt}\nSubject: ${msg.subject}\nBody: ${(msg.bodyHtml || '').replace(/<[^>]*>/g, ' ').slice(0, 2000)}`;
      }
    }

    // Build CRM Profile from Lead, Company, or Franchisee
    const profileParts: string[] = [];

    if (resolvedLeadId) {
      const leadSnap = await db.collection('leads').doc(resolvedLeadId).get();
      if (leadSnap.exists) {
        const leadData = leadSnap.data()!;
        profileParts.push(`Lead Record:
Company Name: ${leadData.companyName || 'Unknown'}
Current CRM Status: ${leadData.status || 'New'}
Industry: ${leadData.industryCategory || 'Unknown'}
Assigned Rep: ${leadData.dialerAssigned || leadData.salesRepAssigned || 'Unassigned'}`);

        if (!messageId) {
          const emailsSnap = await db
            .collection('leads')
            .doc(resolvedLeadId)
            .collection('emails')
            .orderBy('sentAt', 'desc')
            .limit(5)
            .get();
          if (!emailsSnap.empty) {
            emailHistory = emailsSnap.docs
              .map((d) => {
                const data = d.data();
                return `Sender: ${data.sender} | Date: ${data.sentAt}\nSubject: ${data.subject}\nBody: ${data.bodyHtml}\n---`;
              })
              .reverse()
              .join('\n');
          }
        }
      }
    }

    if (resolvedCompanyId) {
      const compSnap = await db.collection('companies').doc(resolvedCompanyId).get();
      if (compSnap.exists) {
        const comp = compSnap.data()!;
        profileParts.push(`Customer Company Record:
Company Name: ${comp.companyName || comp.name || 'Unknown'}
Account Status: ${comp.status || 'Active'}
Account Type: ${comp.accountType || 'Unknown'}
Account Manager: ${comp.accountManager || 'Unassigned'}`);
      }
    }

    if (resolvedFranchiseeId) {
      const franSnap = await db.collection('franchisees').doc(resolvedFranchiseeId).get();
      if (franSnap.exists) {
        const fran = franSnap.data()!;
        profileParts.push(`Franchisee Record:
Name: ${fran.name || fran.companyName || 'Unknown'}
Territory/State: ${fran.state || 'Unknown'}`);
      }
    }

    const leadProfile = profileParts.length > 0
      ? profileParts.join('\n\n')
      : 'No existing CRM record matched for this sender. Treat as a new/external enquiry.';

    const draftText = await generateEmailDraft({
      leadProfile,
      emailHistory,
      mailboxPlaybook,
      classificationSummary,
      customInstruction,
    });

    return NextResponse.json({ success: true, draft: draftText });
  } catch (error: any) {
    console.error('Error generating email draft:', error);
    return NextResponse.json({ success: false, error: error.message }, { status: 500 });
  }
}
