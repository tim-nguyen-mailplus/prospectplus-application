import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendPhysicalEmail, wrapLinksWithTracking } from '@/lib/email-dispatcher';
import { logEmailServer } from '@/services/firebase-server';

import { encryptLeadId } from '@/lib/localmile-security';
import { replaceTemplatePlaceholders, extractUserMobile } from '@/lib/template-replacer';
import { generateFranchiseeProfileToken } from '@/lib/franchisee-token';

const db = getFirestore(adminApp);

function wrapFranchiseeEmailBody(innerContent: string): string {
  return `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>MailPlus Notification</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <table width="100%" border="0" cellspacing="0" cellpadding="0" style="background-color: #f4f7f8; padding: 20px 0;">
    <tr>
      <td align="center">
        <table class="container" align="center" width="600" border="0" cellspacing="0" cellpadding="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.05);">
          <!-- Brand Banner -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>

          <!-- Main Content -->
          <tr>
            <td style="padding: 36px 32px; color: #2d3748; line-height: 1.6; font-size: 14px;">
              ${innerContent}
            </td>
          </tr>

          <!-- Standard Brand Footer -->
          <tr>
            <td align="center" style="background-color: #f8fafb; padding: 30px 20px; text-align: center; border-top: 1px solid #edf2f7; font-size: 12px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
              <p style="margin: 0 0 6px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                <strong style="font-weight: 700; color: #4a5568;">MailPlus</strong> | Business logistics, made simple.
              </p>
              <p style="margin: 0 0 15px; font-size: 12px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Powered by MailPlus Australia
              </p>
              <p style="margin: 0; font-size: 11px; color: #a0aec0; font-family: 'Inter', system-ui, -apple-system, sans-serif; line-height: 1.5;">
                &copy; 2026 MailPlus. All rights reserved. <br />
                If you have questions regarding this notice, please contact your State Franchise Manager or MailPlus IT.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { campaignId, forceResend } = body;

    if (!campaignId) {
      return NextResponse.json(
        { success: false, message: 'Missing campaignId parameter.' },
        { status: 400 }
      );
    }

    const urlObj = new URL(request.url);
    let baseUrl = `${urlObj.protocol}//${urlObj.host}`;
    if (baseUrl.includes('0.0.0.0') || baseUrl.includes('127.0.0.1')) {
      baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
    }

    const result = await executeCampaignSend(campaignId, baseUrl, { forceResend });
    return NextResponse.json(result, { status: result.success ? 200 : 500 });
  } catch (error: any) {
    console.error('Error in /api/campaigns/send:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'System failure compiling campaign.' },
      { status: 500 }
    );
  }
}

/**
 * Core campaign execution engine with chunked/batched transmission,
 * idempotency deduplication, and atomic error handling.
 */
export async function executeCampaignSend(
  campaignId: string,
  providedBaseUrl?: string,
  options?: { forceResend?: boolean }
): Promise<{ success: boolean; message: string; metrics: { sent: number; delivered: number; bounced: number; skipped?: number } }> {
  const campaignRef = db.collection('marketing_campaigns').doc(campaignId);
  const nowStr = new Date().toISOString();
  let totalSent = 0;
  let totalDelivered = 0;
  let totalBounced = 0;
  let totalSkipped = 0;

  try {
    const baseUrl = providedBaseUrl || process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';

    // 1. Fetch Campaign
    const campaignDoc = await campaignRef.get();
    if (!campaignDoc.exists) {
      return { success: false, message: `Campaign not found: ${campaignId}`, metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    const campaignData = campaignDoc.data();
    if (!campaignData) {
      return { success: false, message: 'Campaign document is empty.', metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    // Mark as sending
    await campaignRef.update({ status: 'sending', dispatchStartedAt: nowStr, updatedAt: nowStr });

    // 2. Fetch Template
    const templateId = campaignData.templateId;
    if (!templateId) {
      await campaignRef.update({ status: 'failed', lastError: 'No template linked to this campaign.' });
      return { success: false, message: 'No template linked to this campaign.', metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    const templateDoc = await db.collection('marketing_templates').doc(templateId).get();
    if (!templateDoc.exists) {
      await campaignRef.update({ status: 'failed', lastError: `Template not found: ${templateId}` });
      return { success: false, message: `Template not found: ${templateId}`, metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    const templateData = templateDoc.data();
    const templateBody = templateData?.body || '';

    // 3. Fetch targets based on filters
    const targetAudience = campaignData.targetAudience || 'leads';
    const filters = campaignData.audienceFilters || {};
    let targetQuery: any;
    const collectionName = targetAudience === 'franchisees' ? 'franchisees' : 'leads';

    if (targetAudience === 'franchisees') {
      targetQuery = db.collection('franchisees');
      if (filters.salesRepAssigned) {
        targetQuery = targetQuery.where('salesRepAssigned', '==', filters.salesRepAssigned);
      }
    } else {
      targetQuery = db.collection('leads');
      if (filters.dialerAssigned) {
        targetQuery = targetQuery.where('dialerAssigned', '==', filters.dialerAssigned);
      }
      if (filters.franchisee) {
        const matchingIds: string[] = [filters.franchisee];
        try {
          const franDocs = await db.collection('franchisees').where('name', '==', filters.franchisee).get();
          franDocs.forEach(d => {
            matchingIds.push(d.id);
            const internalId = d.data().internalId;
            if (internalId) matchingIds.push(String(internalId));
          });
        } catch (fErr) {
          console.warn('Franchisee lookup error in campaign send:', fErr);
        }
        const uniqueIds = Array.from(new Set(matchingIds));
        if (uniqueIds.length === 1) {
          targetQuery = targetQuery.where('franchisee', '==', uniqueIds[0]);
        } else {
          targetQuery = targetQuery.where('franchisee', 'in', uniqueIds.slice(0, 10));
        }
      }
      if (filters.salesRepAssigned) {
        targetQuery = targetQuery.where('salesRepAssigned', '==', filters.salesRepAssigned);
      }
      if (filters.customerCampaign) {
        targetQuery = targetQuery.where('campaign', '==', filters.customerCampaign);
      }
    }

    const targetSnapshotRaw = await targetQuery.get();

    // In-memory filtering for complex fields (like territoryJson array or large 'in' queries)
    const targetDocs = targetSnapshotRaw.docs.filter((docSnap: any) => {
      const docData = docSnap.data();
      if (targetAudience === 'franchisees') {
        if (filters.selectedFranchisees && filters.selectedFranchisees.length > 0) {
          const selNames = filters.selectedFranchisees.map((s: string) => s.toLowerCase().trim());
          const docName = (docData.name || '').toLowerCase().trim();
          const docId = String(docSnap.id || '').trim();
          const internalId = docData.internalId ? String(docData.internalId).trim() : '';

          const isMatched = selNames.includes(docName) || 
            filters.selectedFranchisees.includes(docId) || 
            (internalId && filters.selectedFranchisees.includes(internalId));

          if (!isMatched) return false;
        }
        if (filters.state) {
          const territories = docData.territoryJson || [];
          const hasState = territories.some((t: any) => t.state?.toUpperCase() === filters.state.toUpperCase());
          if (!hasState) return false;
        }
      } else {
        if (filters.marketingList) {
          if (!docData.marketingLists || !docData.marketingLists.includes(filters.marketingList)) return false;
        }
        if (filters.leadStatus) {
          const currentStatus = docData.status || docData.customerStatus;
          if (currentStatus !== filters.leadStatus) return false;
        }
      }
      return true;
    });

    // Check suppression list
    const suppressionSnap = await db.collection('marketing_suppression_list').get();
    const suppressedEmails = new Set(suppressionSnap.docs.map(doc => doc.id.toLowerCase().trim()));

    // Idempotency: Query existing deliveries for this campaign to avoid sending duplicates
    const existingDeliveriesSnap = await db.collection('campaign_deliveries')
      .where('campaignId', '==', campaignId)
      .get();

    const alreadyDeliveredEmails = new Set<string>();
    if (!options?.forceResend) {
      existingDeliveriesSnap.docs.forEach(d => {
        const email = (d.data().leadEmail || '').toLowerCase().trim();
        if (email) alreadyDeliveredEmails.add(email);
        const st = d.data().status;
        if (st === 'delivered' || st === 'opened' || st === 'clicked') {
          totalDelivered++;
        } else if (st === 'bounced') {
          totalBounced++;
        }
      });
      totalSent = existingDeliveriesSnap.size;
    }

    // Cache for Account Manager phones & Users
    const amPhoneCache = new Map<string, string>();
    const usersSnap = await db.collection('users').get();
    const userMap = new Map<string, any>();
    const userByEmail = new Map<string, any>();
    const userByFranName = new Map<string, any>();
    const userByFranId = new Map<string, any>();

    usersSnap.forEach(doc => {
      const data = doc.data() || {};
      const userObj = { ...data, uid: doc.id };
      const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
      const displayName = (data.displayName || '').trim().toLowerCase();
      const name = (data.name || '').trim().toLowerCase();
      const email = (data.email || '').trim().toLowerCase();
      if (fullName) userMap.set(fullName, userObj);
      if (displayName) userMap.set(displayName, userObj);
      if (name) userMap.set(name, userObj);
      if (email) {
        userMap.set(email, userObj);
        userByEmail.set(email, userObj);
      }
      userMap.set(doc.id.toLowerCase(), userObj);

      if (data.franchisee) {
        userByFranName.set(String(data.franchisee).trim().toLowerCase(), userObj);
      }
      if (data.franchiseeId) {
        userByFranId.set(String(data.franchiseeId).trim(), userObj);
      }
      if (data.franchiseeInternalId) {
        userByFranId.set(String(data.franchiseeInternalId).trim(), userObj);
      }
    });

    interface PreparedSendTask {
      docId: string;
      docData: any;
      docSnap: any;
      companyName: string;
      salesRepAssigned: string;
      franchiseeName: string;
      leadSenderEmail: string;
      rec: {
        email: string;
        name: string;
        contactId?: string;
        localMilePlusAuthLink?: string;
        securityCode?: string;
        franchiseeUid?: string;
        franchiseeId?: string;
        franchiseeName?: string;
        franchiseeMobile?: string;
        contactUpdateLink?: string;
      };
      compiledSubject: string;
      finalHtml: string;
      deliveryId: string;
      deliveryRef: FirebaseFirestore.DocumentReference;
    }

    const tasks: PreparedSendTask[] = [];

    // Compile recipients & templates beforehand
    for (const docSnap of targetDocs) {
      const docId = docSnap.id;
      const docData = docSnap.data();
      const companyName = targetAudience === 'franchisees' ? (docData.name || 'Unknown Company') : (docData.companyName || 'Unknown Company');
      const salesRepAssigned = docData.salesRepAssigned || 'Sales Representative';
      const franchiseeName = targetAudience === 'franchisees' ? (docData.name || 'MailPlus') : (docData.franchisee || 'MailPlus');

      // Determine sender dynamically
      let leadSenderEmail = campaignData.senderEmail || campaignData.replyToEmail || 'info@mailplus.com.au';
      if (campaignData.senderType === 'sales_rep') {
        const repClean = salesRepAssigned.trim().toLowerCase();
        if (repClean === 'lee russell') {
          leadSenderEmail = 'lee.russell@mailplus.com.au';
        } else if (repClean === 'kerina helliwell') {
          leadSenderEmail = 'kerina.helliwell@mailplus.com.au';
        } else if (repClean === 'luke forbes') {
          leadSenderEmail = 'luke.forbes@mailplus.com.au';
        } else {
          leadSenderEmail = campaignData.replyToEmail || campaignData.senderEmail || 'info@mailplus.com.au';
        }
      }

      const recipients: PreparedSendTask['rec'][] = [];

      if (targetAudience === 'franchisees') {
        const fEmail = (docData.email || '').trim().toLowerCase();
        const fName = (docData.name || '').trim();
        const fInternalId = docData.internalId || docSnap.id;

        let matchedUser = null;
        if (docData.currentOwnerUserId) {
          matchedUser = userMap.get(docData.currentOwnerUserId.toLowerCase());
        }
        if (!matchedUser && fEmail) {
          matchedUser = userByEmail.get(fEmail);
        }
        if (!matchedUser && fName) {
          matchedUser = userByFranName.get(fName.toLowerCase());
        }
        if (!matchedUser && fInternalId) {
          matchedUser = userByFranId.get(String(fInternalId));
        }

        const recipientEmail = (matchedUser?.email || docData.email || '').trim();
        if (recipientEmail) {
          const recipientUid = matchedUser?.uid || docData.currentOwnerUserId || docSnap.id;
          const recipientName =
            matchedUser?.displayName ||
            `${matchedUser?.firstName || ''} ${matchedUser?.lastName || ''}`.trim() ||
            docData.mainContact ||
            docData.name ||
            'Franchisee';
          const recipientMobile = matchedUser?.mobileNumber || matchedUser?.phoneNumber || docData.mobile || '';

          const token = generateFranchiseeProfileToken({
            uid: recipientUid,
            email: recipientEmail,
            franchiseeId: fInternalId ? String(fInternalId) : undefined,
          });

          const updateLink = `${baseUrl}/franchisee/update-details?token=${encodeURIComponent(token)}`;

          recipients.push({ 
            email: recipientEmail, 
            name: recipientName,
            franchiseeUid: recipientUid,
            franchiseeId: String(fInternalId),
            franchiseeName: fName || 'MailPlus Franchise',
            franchiseeMobile: recipientMobile,
            contactUpdateLink: updateLink
          });
        }
      } else {
        const contactsSnap = await docSnap.ref.collection('contacts').get();

        if (!contactsSnap.empty) {
          contactsSnap.forEach((contactDoc: any) => {
            const cData = contactDoc.data();
            const email = cData.email;
            const name = cData.name || 'Valued Customer';
            
            if (email && cData.sendEmail !== 'no' && !cData.optedOut) {
              recipients.push({ email, name, contactId: contactDoc.id, localMilePlusAuthLink: cData.localMilePlusAuthLink || '', securityCode: cData.securityCode || '' });
            }
          });
        } else {
          const email = docData.customerServiceEmail;
          if (email) {
            recipients.push({ email, name: docData.companyName || 'Valued Customer' });
          }
        }
      }

      for (const rec of recipients) {
        const emailLower = rec.email.toLowerCase().trim();

        if (suppressedEmails.has(emailLower)) {
          totalSkipped++;
          continue;
        }

        if (alreadyDeliveredEmails.has(emailLower)) {
          console.log(`[executeCampaignSend] Skipping duplicate recipient: ${rec.email} (already delivered)`);
          totalSkipped++;
          continue;
        }

        const deliveryRef = db.collection('campaign_deliveries').doc();
        const deliveryId = deliveryRef.id;

        let compiledBody = templateBody;
        const contactFirstName = rec.name.split(' ')[0];

        const amName = docData.accountManagerAssigned || docData.salesRepAssigned || '';
        let amMobile = amPhoneCache.get(amName);
        if (amMobile === undefined) {
          if (amName) {
            const amNameLower = amName.trim().toLowerCase();
            const matchedUser = userMap.get(amNameLower);
            amMobile = matchedUser?.mobileNumber || matchedUser?.mobile || matchedUser?.phoneNumber || matchedUser?.phone || matchedUser?.aircallPhoneNumber || '';
          } else {
            amMobile = '';
          }
          amPhoneCache.set(amName, amMobile as string);
        }

        let scheduledServiceDate = docData.scheduledServiceDate || '';
        if (!scheduledServiceDate && docData.services && docData.services.length > 0) {
          scheduledServiceDate = docData.services[0].startDate || docData.services[0].trialStartDate || '';
        }
        if (scheduledServiceDate) {
          try {
            const dateObj = new Date(scheduledServiceDate);
            if (!isNaN(dateObj.getTime())) {
              const dd = String(dateObj.getDate()).padStart(2, '0');
              const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
              const yyyy = dateObj.getFullYear();
              scheduledServiceDate = `${dd}/${mm}/${yyyy}`;
            }
          } catch {
            // Keep original string
          }
        }

        const localMileLink = docData.localMileRegistrationLink || (docSnap.id ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(docSnap.id)}` : '');
        const localMileActivationLink = rec.localMilePlusAuthLink || docData.localMileActivationLink || localMileLink;
        const localMileSecurityCode = rec.securityCode || docData.securityCode || docData.localMileSecurityCode || '';
        const sofPublicLink = docData.sofLink || (docData as any).standingOrderFormLink || (docSnap.id ? `https://prospectplus.com.au/sof/${encryptLeadId(docSnap.id)}` : '');

        const placeholderCtx = {
          lead: { ...docData, id: docSnap.id },
          contact: { name: rec.name, firstName: contactFirstName, localMilePlusAuthLink: rec.localMilePlusAuthLink, securityCode: rec.securityCode },
          accountManager: {
            name: amName,
            mobile: amMobile,
            calendly: docData.salesRepAssignedCalendlyLink || ''
          },
          salesRep: salesRepAssigned,
          franchisee: {
            name: rec.franchiseeName || franchiseeName,
            mainContact: rec.name,
            email: rec.email,
            mobile: rec.franchiseeMobile || '',
            contactUpdateLink: rec.contactUpdateLink || ''
          },
          senderEmail: leadSenderEmail,
          scheduledServiceDate,
          customLinks: {
            localMileLink,
            localMileActivationLink,
            localMileSecurityCode,
            sofLink: sofPublicLink,
            franchiseeContactUpdateLink: rec.contactUpdateLink || '',
            contactUpdateLink: rec.contactUpdateLink || ''
          }
        };

        compiledBody = replaceTemplatePlaceholders(compiledBody, placeholderCtx);
        let compiledSubject = replaceTemplatePlaceholders(campaignData.subjectLine || '', placeholderCtx);

        if (targetAudience === 'franchisees' && rec.contactUpdateLink) {
          compiledBody = compiledBody
            .replace(/\{\{\s*(?:franchisee_contact_update_link|Franchisee\.ContactUpdateLink|contact_update_link|contact_update_url|update_link)\s*\}\}/gi, rec.contactUpdateLink)
            .replace(/\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi, rec.franchiseeName || 'MailPlus Franchise')
            .replace(/\{\{\s*(?:Franchisee\.MainContact|Contact\.Name|first_name|name)\s*\}\}/gi, rec.name)
            .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, rec.email)
            .replace(/\{\{\s*Franchisee\.Mobile\s*\}\}/gi, rec.franchiseeMobile || '');

          compiledSubject = compiledSubject
            .replace(/\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi, rec.franchiseeName || 'MailPlus Franchise')
            .replace(/\{\{\s*(?:Franchisee\.MainContact|Contact\.Name|first_name|name)\s*\}\}/gi, rec.name)
            .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, rec.email);
        }

        if (targetAudience === 'franchisees') {
          const isAlreadyWrapped =
            compiledBody.trim().toLowerCase().startsWith('<!doctype') ||
            compiledBody.trim().toLowerCase().startsWith('<html');
          if (!isAlreadyWrapped) {
            compiledBody = wrapFranchiseeEmailBody(compiledBody);
          }
        }

        const wrappedBody = wrapLinksWithTracking(compiledBody, deliveryId, baseUrl);
        const unsubscribeUrl = `${baseUrl}/api/campaigns/track/unsubscribe?id=${deliveryId}`;

        let finalHtml = wrappedBody;
        if (finalHtml.includes('{{unsubscribe_link}}') || finalHtml.includes('{{unsubscribe_url}}')) {
          finalHtml = finalHtml.replace(/\{\{unsubscribe_link\}\}/gi, unsubscribeUrl);
          finalHtml = finalHtml.replace(/\{\{unsubscribe_url\}\}/gi, unsubscribeUrl);
        } else if (targetAudience !== 'franchisees') {
          const footerUnsubscribe = `
            <br><br>
            <div style="font-size:12px;color:#777;border-top:1px solid #eee;padding-top:12px;font-family:sans-serif;margin-top:24px;text-align:left;">
              This email was sent by ${campaignData.senderName || 'MailPlus'} via MailPlus Outbound System.
              <br>
              If you no longer wish to receive marketing communications, you can 
              <a href="${unsubscribeUrl}" style="color:#095c7b;text-decoration:underline;">unsubscribe here</a>.
            </div>
          `;
          finalHtml += footerUnsubscribe;
        }

        const trackingPixel = `<img src="${baseUrl}/api/campaigns/track/open?id=${deliveryId}" width="1" height="1" alt="" style="display:none;" />`;
        finalHtml += trackingPixel;

        tasks.push({
          docId,
          docData,
          docSnap,
          companyName,
          salesRepAssigned,
          franchiseeName,
          leadSenderEmail,
          rec,
          compiledSubject,
          finalHtml,
          deliveryId,
          deliveryRef
        });
      }
    }

    console.log(`[executeCampaignSend] Ready to process ${tasks.length} new recipients (Batch size 5). Previously sent: ${alreadyDeliveredEmails.size}.`);

    // 4. Concurrently process in batches of 5
    const BATCH_SIZE = 5;
    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const chunk = tasks.slice(i, i + BATCH_SIZE);
      await Promise.all(chunk.map(async (task) => {
        try {
          const emailLower = task.rec.email.toLowerCase().trim();
          const isBouncedSimulated = emailLower.endsWith('@bounce.com') || emailLower.includes('invalid') || emailLower.includes('hardbounce');
          
          let status = 'delivered';
          let isRealBounced = false;
          let errorMessage = '';

          if (isBouncedSimulated) {
            status = 'bounced';
          } else {
            const sendResult = await sendPhysicalEmail({
              deliveryId: task.deliveryId,
              to: task.rec.email,
              subject: task.compiledSubject,
              html: task.finalHtml,
              customFrom: task.leadSenderEmail,
              campaignId,
              campaignName: campaignData.name,
              skipTracking: true
            });

            if (!sendResult.success) {
              status = 'bounced';
              isRealBounced = true;
              errorMessage = sendResult.error || 'Transmission failed.';
            } else if (sendResult.simulated) {
              console.log(`[Bulk Campaign] Simulated dispatch to: ${task.rec.email}`);
            } else {
              console.log(`[Bulk Campaign] Dispatched to: ${task.rec.email}`);
            }
          }

          const isBounced = status === 'bounced';

          await task.deliveryRef.set({
            id: task.deliveryId,
            campaignId,
            leadId: targetAudience === 'leads' ? task.docId : null,
            franchiseeId: targetAudience === 'franchisees' ? task.docId : null,
            contactId: task.rec.contactId || null,
            leadEmail: task.rec.email,
            leadName: task.rec.name,
            companyName: task.companyName,
            salesRepName: task.salesRepAssigned,
            sentAt: nowStr,
            status,
            bounceType: isBounced ? 'hard' : null,
            openedAt: [],
            clickedAt: [],
            clickEvents: [],
            clickedButtons: [],
            unsubscribedAt: null
          });

          await task.docSnap.ref.collection('activity').add({
            type: 'Email',
            date: nowStr,
            notes: `Outbound campaign email sent: '${campaignData.subjectLine}'. Status: ${status === 'bounced' ? `Bounced${isRealBounced ? ` (Error: ${errorMessage})` : ' (Hard)'}` : 'Delivered (Outlook MailPlus network)'}.`,
            author: campaignData.senderName || 'Outbound Campaign Engine'
          }).catch((err: any) => console.warn('Activity log write error:', err));

          await logEmailServer(task.docId, {
            subject: campaignData.subjectLine,
            bodyHtml: task.finalHtml,
            sentAt: nowStr,
            sender: campaignData.senderEmail || 'info@mailplus.com.au',
            recipient: task.rec.email,
            status: status,
            campaignId: campaignId
          }, collectionName as 'leads' | 'companies' | 'franchisees').catch((err: any) => console.warn('Email log write error:', err));

          totalSent++;
          if (status === 'delivered') {
            totalDelivered++;
          } else {
            totalBounced++;
          }
        } catch (itemErr: any) {
          console.error(`[Bulk Campaign] Error sending to ${task.rec.email}:`, itemErr);
          totalSent++;
          totalBounced++;
        }
      }));
    }

    // 5. Finalize Campaign status in Firestore
    await campaignRef.update({
      status: 'sent',
      sentAt: nowStr,
      updatedAt: nowStr,
      'metrics.sent': totalSent,
      'metrics.delivered': totalDelivered,
      'metrics.bounced': totalBounced
    });

    return {
      success: true,
      message: `Campaign dispatched successfully. Processed ${totalSent} recipient(s).`,
      metrics: {
        sent: totalSent,
        delivered: totalDelivered,
        bounced: totalBounced,
        skipped: totalSkipped
      }
    };

  } catch (fatalErr: any) {
    console.error(`[executeCampaignSend] Fatal failure for campaign ${campaignId}:`, fatalErr);
    await campaignRef.update({
      status: 'failed',
      lastError: fatalErr.message || 'Fatal execution error',
      updatedAt: nowStr
    }).catch(() => {});

    return {
      success: false,
      message: fatalErr.message || 'System failure compiling campaign.',
      metrics: {
        sent: totalSent,
        delivered: totalDelivered,
        bounced: totalBounced,
        skipped: totalSkipped
      }
    };
  }
}

/**
 * Parses HTML body and wraps hyperlinks and buttons in tracking redirects.
 */
function wrapLinks(html: string, deliveryId: string, baseUrl: string): string {
  return wrapLinksWithTracking(html, deliveryId, baseUrl);
}
