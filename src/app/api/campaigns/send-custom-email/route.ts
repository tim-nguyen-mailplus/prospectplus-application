import { NextResponse } from 'next/server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getFranchiseeLeaveLinks, tokenizeLeaveRegisterLinksInHtml } from '@/lib/franchisee-leave-links';
import { requireUser } from '@/lib/api-auth';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  const authResult = await requireUser(request, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const body = await request.json();
    const {
      to,
      subject,
      html,
      customFrom,
      cc,
      bcc,
      attachments,
      isTemplate,
      leadId,
      ticketId,
      notifyOnOpen,
      notifyUserId,
      notifyUserEmail,
      trackingCategory,
      includedAcceptTermsButton,
      authorName,
      sharedMailboxId,
      replyToMessageId,
      conversationId,
    } = body;

    if (!to || !subject || !html) {
      return NextResponse.json(
        { success: false, message: 'Missing required fields: to, subject, html.' },
        { status: 400 }
      );
    }

    // Fetch brand profile details
    const brandSnap = await db.collection('brandProfiles').doc('default_company').get();
    const brandData = brandSnap.exists ? brandSnap.data() : null;
    const primaryColor = brandData?.designTokens?.primaryColor || '#095C7B';
    const fontFamily = brandData?.designTokens?.fontFamily || '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif';
    const logoUrl = brandData?.designTokens?.logoUrl || '';

    const wrapEmailHtml = (htmlContent: string) => `
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <style>
      body { 
        font-family: ${fontFamily}; 
        color: #2e2e2e; 
        line-height: 1.6; 
        padding: 20px; 
        margin: 0;
        background-color: #f8fafc;
      }
      h1, h2, h3 { color: ${primaryColor}; font-weight: normal; margin-top: 0; }
      p { margin-bottom: 16px; }
      a { color: ${primaryColor}; text-decoration: underline; }
      .brand-logo {
        max-height: 48px;
        max-width: 150px;
        display: block;
        margin: 0 auto;
      }
      .preview-footer {
        margin-top: 24px;
        padding-top: 12px;
        border-top: 1px solid #eaeaea;
        font-size: 11px;
        color: #888;
      }
      .logo-header {
        background-color: #095c7b;
        padding: 20px;
        border-top-left-radius: 8px;
        border-top-right-radius: 8px;
        text-align: center;
      }
      .email-body {
        padding: 20px;
      }
      table {
        border-collapse: collapse;
        width: 100%;
        margin: 16px 0;
      }
      table td, table th {
        border: 1px solid #ced4da;
        padding: 8px;
        text-align: left;
      }
      table th {
        font-weight: bold;
        background-color: #f1f3f5;
      }
      .email-content {
        background-color: #ffffff;
        border-radius: 8px;
        box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        border: 1px solid #e2e8f0;
        max-width: 600px;
        margin: 0 auto;
      }
    </style>
  </head>
  <body>
    <div class="email-content">
      ${logoUrl ? `
      <div class="logo-header">
        <img src="${logoUrl}" class="brand-logo" alt="Logo" />
      </div>
      ` : ''}
      <div class="email-body">
        ${htmlContent}
      </div>
    </div>
  </body>
</html>
    `;

    const wrapEmailHtmlTemplate = (htmlContent: string) => `
<!DOCTYPE html>
<html>
  <head>
    <meta charset="utf-8">
    <style>
      body { 
        font-family: ${fontFamily}; 
        color: #2e2e2e; 
        line-height: 1.6; 
        padding: 20px; 
        margin: 0;
        background-color: #f8fafc;
      }
      h1, h2, h3 { color: ${primaryColor}; font-weight: normal; margin-top: 0; }
      p { margin-bottom: 16px; }
      a { color: ${primaryColor}; text-decoration: underline; }
      table {
        border-collapse: collapse;
        width: 100%;
        margin: 16px 0;
      }
      table td, table th {
        border: 1px solid #ced4da;
        padding: 8px;
        text-align: left;
      }
      table th {
        font-weight: bold;
        background-color: #f1f3f5;
      }
      .email-content {
        background-color: #ffffff;
        border-radius: 8px;
        box-shadow: 0 1px 3px rgba(0,0,0,0.1);
        border: 1px solid #e2e8f0;
        max-width: 600px;
        margin: 0 auto;
        padding: 20px;
      }
      .brand-logo {
        max-height: 48px;
        max-width: 150px;
        display: block;
        margin-bottom: 24px;
      }
      .preview-footer {
        margin-top: 24px;
        padding-top: 12px;
        border-top: 1px solid #eaeaea;
        font-size: 11px;
        color: #888;
      }
    </style>
  </head>
  <body>
    <div class="email-content">
      ${htmlContent}
    </div>
  </body>
</html>
    `;

    const urlObj = new URL(request.url);
    let baseUrl = `${urlObj.protocol}//${urlObj.host}`;
    if (baseUrl.includes('0.0.0.0') || baseUrl.includes('127.0.0.1')) {
      baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
    }
    const unsubscribeUrl = `${baseUrl}/api/campaigns/track/unsubscribe`;

    const isAlreadyWrapped = html.trim().toLowerCase().startsWith('<!doctype') || html.trim().toLowerCase().startsWith('<html') || html.trim().toLowerCase().startsWith('<table');
    let formattedHtml = isAlreadyWrapped ? html : (isTemplate ? wrapEmailHtmlTemplate(html) : wrapEmailHtml(html));
    formattedHtml = formattedHtml
      .replace(/\{\{unsubscribe_link\}\}/gi, unsubscribeUrl)
      .replace(/\{\{unsubscribe_url\}\}/gi, unsubscribeUrl);

    // If email contains franchisee portal / leave register links or placeholders, tokenize uniquely for recipient email
    const recipientClean = String(to).trim().toLowerCase();
    const isLeaveRegister =
      formattedHtml.includes('leave_register') ||
      formattedHtml.includes('leave-register') ||
      formattedHtml.includes('no_leave');
    const hasFranchiseeTokens =
      isLeaveRegister ||
      formattedHtml.includes('update-details') ||
      formattedHtml.includes('contact_update') ||
      /\{\{\s*Franchisee\./i.test(formattedHtml);

    let finalCustomFrom = customFrom;
    let finalCc = cc;

    if (isLeaveRegister && !finalCustomFrom) {
      finalCustomFrom = 'MailPlus Customer Service <customerservice@mailplus.com.au>';
    }

    if (hasFranchiseeTokens && recipientClean) {
      try {
        const leaveLinks = await getFranchiseeLeaveLinks({
          email: recipientClean,
          baseUrl,
        });
        formattedHtml = tokenizeLeaveRegisterLinksInHtml(formattedHtml, leaveLinks);

        if (isLeaveRegister && leaveLinks.email && leaveLinks.email !== recipientClean) {
          const existingCcs = finalCc ? finalCc.split(',').map((s: string) => s.trim().toLowerCase()) : [];
          if (!existingCcs.includes(leaveLinks.email)) {
            finalCc = finalCc ? `${finalCc}, ${leaveLinks.email}` : leaveLinks.email;
          }
        }
      } catch (tokenErr) {
        console.warn('[send-custom-email] Failed to tokenize franchisee links:', tokenErr);
      }
    }

    const sendResult = await sendPhysicalEmail({
      to,
      subject,
      html: formattedHtml,
      customFrom: finalCustomFrom,
      cc: finalCc,
      bcc,
      attachments,
      ticketId,
      leadId,
      notifyOnOpen,
      notifyUserId,
      notifyUserEmail,
      trackingCategory
    });

    if (!sendResult.success) {
      return NextResponse.json(
        { success: false, message: sendResult.error || 'Failed to dispatch email.' },
        { status: 500 }
      );
    }

    // Locate the matching lead and/or company in Firestore to store the sent message details
    try {
      const nowStr = new Date().toISOString();
      const targetRefs: FirebaseFirestore.DocumentReference[] = [];

      if (leadId) {
        const lRef = db.collection('leads').doc(leadId);
        const cRef = db.collection('companies').doc(leadId);
        const [lSnap, cSnap] = await Promise.all([lRef.get(), cRef.get()]);
        if (lSnap.exists) targetRefs.push(lRef);
        if (cSnap.exists) targetRefs.push(cRef);
        if (targetRefs.length === 0) {
          targetRefs.push(lRef);
        }
      } else {
        const searchEmail = to.includes(',') ? to.split(',')[0].toLowerCase().trim() : to.toLowerCase().trim();
        const contactsSnap = await db.collectionGroup('contacts').where('email', '==', searchEmail).limit(1).get();
        if (!contactsSnap.empty) {
          const contactDoc = contactsSnap.docs[0];
          if (contactDoc.ref.parent.parent) {
            targetRefs.push(contactDoc.ref.parent.parent);
          }
        }
      }

      const attachmentNote = Array.isArray(attachments) && attachments.length > 0
        ? ` [Attachments: ${attachments.map((a: any) => a.name).join(', ')}]`
        : '';
      const tncNote = includedAcceptTermsButton ? ` [Included "Accept T&C's" button]` : '';

      for (const ref of targetRefs) {
        if (includedAcceptTermsButton) {
          await ref.update({
            tncSentAt: nowStr,
            tncSentTo: to,
            updatedAt: nowStr,
          }).catch(() => {});
        }

        await ref.collection('emails').add({
          subject,
          bodyHtml: formattedHtml,
          sentAt: nowStr,
          sender: customFrom || 'campaigns@mailplus.com.au',
          recipient: to,
          cc: cc || null,
          bcc: bcc || null,
          attachments: attachments || [],
          includedAcceptTermsButton: !!includedAcceptTermsButton,
          status: sendResult.simulated ? 'simulated' : 'sent'
        });

        await ref.collection('activity').add({
          type: 'Email',
          date: nowStr,
          notes: `Sent email: '${subject}' to ${to}.${tncNote}${attachmentNote}`,
          author: authorName || customFrom || 'Account Manager'
        });
      }
      // Log outbound message in shared_mailbox_messages if sent from a Shared Mailbox
      if (sharedMailboxId) {
        const mbSnap = await db.collection('shared_mailboxes').doc(sharedMailboxId).get();
        const mbData = mbSnap.exists ? mbSnap.data() : null;
        const senderAddr = mbData?.email || (finalCustomFrom ? finalCustomFrom : 'campaigns@mailplus.com.au');
        const senderProf = authResult.user.userProfile || {};
        const repName =
          authorName ||
          senderProf.displayName ||
          senderProf.name ||
          `${senderProf.firstName || ''} ${senderProf.lastName || ''}`.trim() ||
          authResult.user.email ||
          'Team Member';

        await db.collection('shared_mailbox_messages').add({
          mailboxId: sharedMailboxId,
          mailboxEmail: String(senderAddr).toLowerCase(),
          mailboxDisplayName: mbData?.displayName || senderAddr,
          direction: 'outbound',
          senderEmail: String(senderAddr).toLowerCase(),
          senderName: repName,
          recipientEmail: String(to).toLowerCase(),
          subject,
          bodyHtml: formattedHtml,
          bodyPreview: formattedHtml.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200),
          receivedAt: nowStr,
          conversationId: conversationId || null,
          status: 'replied',
          repliedByUid: authResult.user.uid,
          repliedByName: repName,
          leadId: leadId || null,
        });

        if (replyToMessageId) {
          await db.collection('shared_mailbox_messages').doc(replyToMessageId).update({
            status: 'replied',
            repliedAt: nowStr,
            repliedByUid: authResult.user.uid,
            repliedByName: repName,
          }).catch(() => {});
        }
      }
    } catch (dbErr) {
      console.error('[Send Custom Email DB Logging Exception]:', dbErr);
    }

    return NextResponse.json({
      success: true,
      message: 'Email dispatched successfully.',
      simulated: sendResult.simulated
    });

  } catch (error: any) {
    console.error('Error in send-custom-email API:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Server error during send.' },
      { status: 500 }
    );
  }
}
