import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendPhysicalEmail, wrapLinksWithTracking } from '@/lib/email-dispatcher';
import { logEmailServer } from '@/services/firebase-server';
import { encryptLeadId } from '@/lib/localmile-security';
import { replaceTemplatePlaceholders, extractUserName, extractUserAircallNumber, extractUserTelcodeNumber } from '@/lib/template-replacer';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { getRepresentativePhoneNumber } from '@/lib/telephony';
import { getCurrentFuelSurchargeRate } from '@/lib/fuel-surcharge-history-server';
import { generateFranchiseeProfileToken } from '@/lib/franchisee-token';
import { getFranchiseeLeaveLinks, tokenizeLeaveRegisterLinksInHtml } from '@/lib/franchisee-leave-links';
import { requireUser } from '@/lib/api-auth';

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

/**
 * GET /api/campaigns/resend-unopened?campaignId=XYZ
 * Analyzes campaign deliveries and calculates net eligible unopened recipients.
 */
export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const campaignId = searchParams.get('campaignId');

    if (!campaignId) {
      return NextResponse.json(
        { success: false, message: 'Missing campaignId parameter.' },
        { status: 400 }
      );
    }

    const campaignDoc = await db.collection('marketing_campaigns').doc(campaignId).get();
    if (!campaignDoc.exists) {
      return NextResponse.json(
        { success: false, message: `Campaign not found: ${campaignId}` },
        { status: 404 }
      );
    }

    const campaignData = campaignDoc.data() || {};

    // Fetch all deliveries for this campaign
    const deliveriesSnap = await db.collection('campaign_deliveries')
      .where('campaignId', '==', campaignId)
      .get();

    const deliveries = deliveriesSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as any[];

    // Fetch suppression list
    const suppressionSnap = await db.collection('marketing_suppression_list').get();
    const suppressedEmails = new Set(suppressionSnap.docs.map(doc => doc.id.toLowerCase().trim()));

    // Identify which email addresses have opened at least one delivery across any wave
    const openedEmails = new Set<string>();
    const unsubscribedEmails = new Set<string>();
    const bouncedEmails = new Set<string>();

    // Determine current max wave number
    let maxWave = 1;
    deliveries.forEach(d => {
      const w = d.waveNumber || 1;
      if (w > maxWave) maxWave = w;

      const email = (d.leadEmail || '').toLowerCase().trim();
      if (!email) return;

      if (d.openedAt && Array.isArray(d.openedAt) && d.openedAt.length > 0) {
        openedEmails.add(email);
      }
      if (d.clickedAt && Array.isArray(d.clickedAt) && d.clickedAt.length > 0) {
        openedEmails.add(email);
      }
      if (d.unsubscribedAt) {
        unsubscribedEmails.add(email);
      }
      if (d.status === 'bounced') {
        bouncedEmails.add(email);
      }
    });

    // Find latest delivery per unique email
    const latestDeliveryByEmail = new Map<string, any>();
    deliveries.forEach(d => {
      const email = (d.leadEmail || '').toLowerCase().trim();
      if (!email) return;
      const existing = latestDeliveryByEmail.get(email);
      if (!existing || new Date(d.sentAt || 0) > new Date(existing.sentAt || 0)) {
        latestDeliveryByEmail.set(email, d);
      }
    });

    let totalInitialDispatched = 0;
    let alreadyOpenedCount = 0;
    let bouncedExcludedCount = 0;
    let optedOutExcludedCount = 0;
    let suppressedExcludedCount = 0;

    const eligibleRecipients: any[] = [];

    latestDeliveryByEmail.forEach((del, email) => {
      totalInitialDispatched++;

      if (openedEmails.has(email)) {
        alreadyOpenedCount++;
        return;
      }

      if (bouncedEmails.has(email) || del.status === 'bounced') {
        bouncedExcludedCount++;
        return;
      }

      if (unsubscribedEmails.has(email) || del.unsubscribedAt) {
        optedOutExcludedCount++;
        return;
      }

      if (suppressedEmails.has(email)) {
        suppressedExcludedCount++;
        return;
      }

      eligibleRecipients.push({
        deliveryId: del.id,
        leadId: del.leadId || null,
        franchiseeId: del.franchiseeId || null,
        contactId: del.contactId || null,
        leadEmail: del.leadEmail,
        leadName: del.leadName || del.companyName || 'Recipient',
        companyName: del.companyName || '-',
        salesRepName: del.salesRepName || '',
        sentAt: del.sentAt,
        waveNumber: del.waveNumber || 1
      });
    });

    return NextResponse.json({
      success: true,
      campaignId,
      campaignName: campaignData.name || 'Campaign',
      targetAudience: campaignData.targetAudience || 'leads',
      originalSubject: campaignData.subjectLine || '',
      currentWave: maxWave,
      nextWave: maxWave + 1,
      attachments: Array.isArray(campaignData.attachments) ? campaignData.attachments : [],
      summary: {
        totalInitialDispatched,
        alreadyOpened: alreadyOpenedCount,
        bouncedExcluded: bouncedExcludedCount,
        optedOutExcluded: optedOutExcludedCount,
        suppressedExcluded: suppressedExcludedCount,
        eligibleUnopenedCount: eligibleRecipients.length
      },
      eligibleRecipients
    });

  } catch (error: any) {
    console.error('Error fetching resend preview:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to fetch resend preview.' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/campaigns/resend-unopened
 * Dispatches a new wave of emails to eligible unopened recipients with isolated delivery IDs.
 */
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { 
      campaignId, 
      customSubject, 
      overrideTemplateId, 
      excludedParentDeliveryIds = [] 
    } = body;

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

    // 1. Fetch Campaign
    const campaignRef = db.collection('marketing_campaigns').doc(campaignId);
    const campaignDoc = await campaignRef.get();

    if (!campaignDoc.exists) {
      return NextResponse.json(
        { success: false, message: `Campaign not found: ${campaignId}` },
        { status: 404 }
      );
    }

    const campaignData = campaignDoc.data() || {};

    let currentUserProfile: Record<string, any> | null = null;
    const authHeader = request.headers.get('Authorization') || request.headers.get('authorization');
    if (authHeader && authHeader.startsWith('Bearer ')) {
      const authResult = await requireUser(request);
      if (authResult.user) {
        currentUserProfile = authResult.user.userProfile || null;
        const activeRoleLower = (authResult.user.activeRole || authResult.user.role || '').toLowerCase().replace(/_/g, ' ').trim();
        if (activeRoleLower === 'customer service' || activeRoleLower === 'customer success') {
          if (campaignData.createdBy !== authResult.user.uid) {
            return NextResponse.json(
              { success: false, message: 'You can only resend campaigns that you have created.' },
              { status: 403 }
            );
          }
        }
      }
    }

    const targetAudience = campaignData.targetAudience || 'leads';
    const templateId = overrideTemplateId || campaignData.templateId;
    const currentFuelSurchargeRate = await getCurrentFuelSurchargeRate();

    if (!templateId) {
      return NextResponse.json(
        { success: false, message: 'No template associated with this campaign.' },
        { status: 400 }
      );
    }

    // 2. Fetch Template
    const templateDoc = await db.collection('marketing_templates').doc(templateId).get();
    if (!templateDoc.exists) {
      return NextResponse.json(
        { success: false, message: `Template not found: ${templateId}` },
        { status: 404 }
      );
    }

    const templateData = templateDoc.data() || {};
    const templateBody = templateData.body || '';

    // 3. Fetch all deliveries to identify unopened contacts
    const deliveriesSnap = await db.collection('campaign_deliveries')
      .where('campaignId', '==', campaignId)
      .get();

    const deliveries = deliveriesSnap.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as any[];

    // Fetch suppression list
    const suppressionSnap = await db.collection('marketing_suppression_list').get();
    const suppressedEmails = new Set(suppressionSnap.docs.map(doc => doc.id.toLowerCase().trim()));

    // Cache users for account manager phones & details
    const usersSnap = await db.collection('users').get();
    const userMap = new Map<string, any>();
    usersSnap.forEach(uDoc => {
      const uData = uDoc.data() || {};
      const full = `${uData.firstName || ''} ${uData.lastName || ''}`.trim().toLowerCase();
      const disp = (uData.displayName || '').trim().toLowerCase();
      const email = (uData.email || '').trim().toLowerCase();
      if (full) userMap.set(full, uData);
      if (disp) userMap.set(disp, uData);
      if (email) userMap.set(email, uData);
      userMap.set(uDoc.id.toLowerCase(), uData);
    });

    const amPhoneCache = new Map<string, string>();

    // Identify emails that have opened at least one delivery
    const openedEmails = new Set<string>();
    const unsubscribedEmails = new Set<string>();
    const bouncedEmails = new Set<string>();

    let maxWave = 1;
    deliveries.forEach(d => {
      const w = d.waveNumber || 1;
      if (w > maxWave) maxWave = w;

      const email = (d.leadEmail || '').toLowerCase().trim();
      if (!email) return;

      if (d.openedAt && Array.isArray(d.openedAt) && d.openedAt.length > 0) openedEmails.add(email);
      if (d.clickedAt && Array.isArray(d.clickedAt) && d.clickedAt.length > 0) openedEmails.add(email);
      if (d.unsubscribedAt) unsubscribedEmails.add(email);
      if (d.status === 'bounced') bouncedEmails.add(email);
    });

    const nextWave = maxWave + 1;
    const excludedIds = new Set(Array.isArray(excludedParentDeliveryIds) ? excludedParentDeliveryIds : []);

    // Filter to latest delivery per recipient
    const latestDeliveryByEmail = new Map<string, any>();
    deliveries.forEach(d => {
      const email = (d.leadEmail || '').toLowerCase().trim();
      if (!email) return;
      const existing = latestDeliveryByEmail.get(email);
      if (!existing || new Date(d.sentAt || 0) > new Date(existing.sentAt || 0)) {
        latestDeliveryByEmail.set(email, d);
      }
    });

    const targetsToResend: any[] = [];
    latestDeliveryByEmail.forEach((del, email) => {
      if (excludedIds.has(del.id)) return;
      if (openedEmails.has(email)) return;
      if (bouncedEmails.has(email) || del.status === 'bounced') return;
      if (unsubscribedEmails.has(email) || del.unsubscribedAt) return;
      if (suppressedEmails.has(email)) return;

      targetsToResend.push(del);
    });

    if (targetsToResend.length === 0) {
      return NextResponse.json({
        success: false,
        message: 'No eligible unopened recipients found to resend to.'
      });
    }

    const nowStr = new Date().toISOString();
    let totalSent = 0;
    let totalDelivered = 0;
    let totalBounced = 0;

    const finalSubjectTemplate = customSubject?.trim() || campaignData.subjectLine || templateData.subject || 'Follow-Up: MailPlus Outbound';

    // 4. Send loop
    for (const parentDel of targetsToResend) {
      const targetDocId = parentDel.leadId || parentDel.companyId || parentDel.franchiseeId || parentDel.userId;
      let targetDocData: any = {};
      let resolvedColName: 'leads' | 'companies' | 'franchisees' | 'users' =
        parentDel.sourceCollection || (targetAudience === 'users' ? 'users' : targetAudience === 'franchisees' ? 'franchisees' : targetAudience === 'companies' ? 'companies' : 'leads');

      if (targetDocId) {
        try {
          let tDoc = await db.collection(resolvedColName).doc(targetDocId).get();
          if (!tDoc.exists && resolvedColName === 'leads') {
            tDoc = await db.collection('companies').doc(targetDocId).get();
            if (tDoc.exists) resolvedColName = 'companies';
          }
          if (tDoc.exists) {
            targetDocData = tDoc.data() || {};
          }
        } catch (e) {
          console.warn(`[Resend Engine] Error fetching target doc ${targetDocId}:`, e);
        }
      }

      // Determine sender
      const salesRepAssigned = parentDel.salesRepName || targetDocData.salesRepAssigned || targetDocData.accountManagerAssigned || '';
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

      // AM Mobile Resolution
      const amName = targetDocData.accountManagerAssigned || targetDocData.salesRepAssigned || salesRepAssigned || '';
      let amMobile = amPhoneCache.get(amName);
      if (amMobile === undefined) {
        if (amName) {
          const matchedUser = userMap.get(amName.trim().toLowerCase());
          const activeProvider = (await getTelephonySettingsServer()).activeProvider;
          amMobile = (matchedUser ? getRepresentativePhoneNumber(matchedUser, activeProvider) : '') || matchedUser?.mobileNumber || matchedUser?.mobile || matchedUser?.phoneNumber || '';
        } else {
          amMobile = '';
        }
        amPhoneCache.set(amName, amMobile as string);
      }

      // Create new Delivery ID specifically for this resend wave
      const newDeliveryRef = db.collection('campaign_deliveries').doc();
      const newDeliveryId = newDeliveryRef.id;

      // Contact links & placeholder context
      const contactFirstName = (parentDel.leadName || 'Valued Customer').split(' ')[0];
      const localMileLink = targetDocData.localMileRegistrationLink || (targetDocId ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(targetDocId)}` : '');
      const localMileActivationLink = targetDocData.localMileActivationLink || localMileLink;
      const localMileSecurityCode = targetDocData.securityCode || targetDocData.localMileSecurityCode || '';
      const sofPublicLink = targetDocData.sofLink || targetDocData.standingOrderFormLink || (targetDocId ? `https://prospectplus.com.au/sof/${encryptLeadId(targetDocId)}` : '');

      let franchiseeContactUpdateLink = '';
      let franchiseeLeaveRegisterLink = '';
      let franchiseeNoLeaveLink = '';

      if (parentDel.leadEmail) {
        try {
          const links = await getFranchiseeLeaveLinks({
            email: parentDel.leadEmail,
            franchiseeId: targetDocData.internalId ? String(targetDocData.internalId) : targetDocId,
            baseUrl,
          });
          franchiseeContactUpdateLink = links.contactUpdateLink;
          franchiseeLeaveRegisterLink = links.leaveRegisterLink;
          franchiseeNoLeaveLink = links.noLeaveLink;
        } catch (tErr) {
          console.warn('[resend-unopened] Error generating franchisee links:', tErr);
        }
      }

      const placeholderCtx = {
        lead: { ...targetDocData, id: targetDocId },
        contact: { 
          name: parentDel.leadName, 
          firstName: contactFirstName, 
          localMilePlusAuthLink: localMileActivationLink, 
          securityCode: localMileSecurityCode 
        },
        accountManager: {
          name: amName,
          mobile: amMobile,
          telcodeNumber: (amName && userMap.get(amName.trim().toLowerCase())?.telcodePhoneNumber) || amMobile,
          calendly: targetDocData.salesRepAssignedCalendlyLink || ''
        },
        currentUser: {
          name: extractUserName(currentUserProfile),
          aircallNumber: extractUserAircallNumber(currentUserProfile, (await getTelephonySettingsServer()).activeProvider),
          telcodeNumber: extractUserTelcodeNumber(currentUserProfile, (await getTelephonySettingsServer()).activeProvider)
        },
        fuelSurchargeRate: currentFuelSurchargeRate,
        salesRep: salesRepAssigned,
        franchisee: {
          name: targetDocData.name || parentDel.companyName || 'MailPlus Franchise',
          mainContact: parentDel.leadName,
          email: parentDel.leadEmail,
          mobile: targetDocData.mobile || '',
          contactUpdateLink: franchiseeContactUpdateLink,
          leaveRegisterLink: franchiseeLeaveRegisterLink
        },
        senderEmail: leadSenderEmail,
        scheduledServiceDate: targetDocData.scheduledServiceDate || '',
        customLinks: {
          localMileLink,
          localMileActivationLink,
          localMileSecurityCode,
          sofLink: sofPublicLink,
          franchiseeContactUpdateLink,
          contactUpdateLink: franchiseeContactUpdateLink,
          franchiseeLeaveRegisterLink,
          leaveRegisterLink: franchiseeLeaveRegisterLink,
          franchiseeNoLeaveLink,
          noLeaveLink: franchiseeNoLeaveLink
        }
      };

      let compiledBody = replaceTemplatePlaceholders(templateBody, placeholderCtx);
      let compiledSubject = replaceTemplatePlaceholders(finalSubjectTemplate, placeholderCtx);

      if (targetAudience === 'franchisees' && (franchiseeContactUpdateLink || franchiseeLeaveRegisterLink || franchiseeNoLeaveLink)) {
        compiledBody = compiledBody
          .replace(/\{\{\s*(?:franchisee_contact_update_link|Franchisee\.ContactUpdateLink|contact_update_link|contact_update_url|update_link)\s*\}\}/gi, franchiseeContactUpdateLink)
          .replace(/\{\{\s*(?:franchisee_leave_register_link|Franchisee\.LeaveRegisterLink|leave_register_link|leave_register_url)\s*\}\}/gi, franchiseeLeaveRegisterLink)
          .replace(/\{\{\s*(?:franchisee_no_leave_link|Franchisee\.NoLeaveLink|no_leave_link|no_leave_url)\s*\}\}/gi, franchiseeNoLeaveLink)
          .replace(/\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi, targetDocData.name || 'MailPlus Franchise')
          .replace(/\{\{\s*(?:Franchisee\.MainContact|Contact\.Name|first_name|name)\s*\}\}/gi, parentDel.leadName)
          .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, parentDel.leadEmail);

        compiledSubject = compiledSubject
          .replace(/\{\{\s*(?:Franchisee\.Name|franchisee_name|franchise_name)\s*\}\}/gi, targetDocData.name || 'MailPlus Franchise')
          .replace(/\{\{\s*(?:Franchisee\.MainContact|Contact\.Name|first_name|name)\s*\}\}/gi, parentDel.leadName)
          .replace(/\{\{\s*(?:Franchisee\.Email|email)\s*\}\}/gi, parentDel.leadEmail);
      }

      if (targetAudience === 'franchisees') {
        const isAlreadyWrapped =
          compiledBody.trim().toLowerCase().startsWith('<!doctype') ||
          compiledBody.trim().toLowerCase().startsWith('<html');
        if (!isAlreadyWrapped) {
          compiledBody = wrapFranchiseeEmailBody(compiledBody);
        }
      }

      // Wrap links and action buttons with the NEW delivery ID
      const wrappedBody = wrapLinksWithTracking(compiledBody, newDeliveryId, baseUrl);

      // Invalidate old unsubscribe links & inject new delivery tracking URL
      const unsubscribeUrl = `${baseUrl}/api/campaigns/track/unsubscribe?id=${newDeliveryId}`;
      let finalHtml = wrappedBody;
      if (finalHtml.includes('{{unsubscribe_link}}') || finalHtml.includes('{{unsubscribe_url}}')) {
        finalHtml = finalHtml.replace(/\{\{unsubscribe_link\}\}/gi, unsubscribeUrl);
        finalHtml = finalHtml.replace(/\{\{unsubscribe_url\}\}/gi, unsubscribeUrl);
      } else if (targetAudience !== 'franchisees' && targetAudience !== 'users') {
        finalHtml += `
          <br><br>
          <div style="font-size:12px;color:#777;border-top:1px solid #eee;padding-top:12px;font-family:sans-serif;margin-top:24px;text-align:left;">
            This email was sent by ${campaignData.senderName || 'MailPlus'} via MailPlus Outbound System.
            <br>
            If you no longer wish to receive marketing communications, you can 
            <a href="${unsubscribeUrl}" style="color:#095c7b;text-decoration:underline;">unsubscribe here</a>.
          </div>
        `;
      }

      // Inject NEW open tracking pixel
      const trackingPixel = `<img src="${baseUrl}/api/campaigns/track/open?id=${newDeliveryId}" width="1" height="1" alt="" style="display:none;" />`;
      finalHtml += trackingPixel;

      // Real or Simulated Send
      const emailLower = parentDel.leadEmail.toLowerCase().trim();
      const isBouncedSimulated = emailLower.endsWith('@bounce.com') || emailLower.includes('invalid') || emailLower.includes('hardbounce');

      let status = 'delivered';
      let isRealBounced = false;
      let errorMessage = '';

      if (isBouncedSimulated) {
        status = 'bounced';
      } else {
        const isLeaveRegister =
          finalHtml.includes('leave_register') ||
          finalHtml.includes('leave-register') ||
          finalHtml.includes('no_leave');

        const customFrom = campaignData.senderName
          ? `${campaignData.senderName} <${leadSenderEmail}>`
          : leadSenderEmail;

        let resendCc: string | undefined = undefined;
        const targetFranEmail = String(targetDocData.franchiseeEmail || targetDocData.franchisee_email || '').trim().toLowerCase();
        if (isLeaveRegister && targetFranEmail && targetFranEmail !== emailLower) {
          resendCc = targetFranEmail;
        }

        const sendResult = await sendPhysicalEmail({
          deliveryId: newDeliveryId,
          to: parentDel.leadEmail,
          subject: compiledSubject,
          html: finalHtml,
          customFrom,
          cc: resendCc,
          campaignId,
          campaignName: campaignData.name,
          skipTracking: true,
          attachments: Array.isArray(campaignData.attachments) && campaignData.attachments.length > 0 ? campaignData.attachments : undefined
        });

        if (!sendResult.success) {
          status = 'bounced';
          isRealBounced = true;
          errorMessage = sendResult.error || 'Transmission failed.';
        }
      }

      const isBounced = status === 'bounced';

      // Record the NEW delivery in campaign_deliveries
      await newDeliveryRef.set({
        id: newDeliveryId,
        campaignId,
        parentDeliveryId: parentDel.id,
        waveNumber: nextWave,
        isResend: true,
        leadId: (resolvedColName === 'leads' || resolvedColName === 'companies') ? targetDocId : null,
        companyId: resolvedColName === 'companies' ? targetDocId : null,
        sourceCollection: resolvedColName,
        franchiseeId: resolvedColName === 'franchisees' ? targetDocId : null,
        userId: resolvedColName === 'users' ? targetDocId : null,
        contactId: parentDel.contactId || null,
        leadEmail: parentDel.leadEmail,
        leadName: parentDel.leadName,
        companyName: parentDel.companyName,
        salesRepName: salesRepAssigned,
        subject: compiledSubject,
        attachments: Array.isArray(campaignData.attachments) && campaignData.attachments.length > 0 ? campaignData.attachments : null,
        sentAt: nowStr,
        status,
        bounceType: isBounced ? 'hard' : null,
        openedAt: [],
        clickedAt: [],
        clickEvents: [],
        clickedButtons: [],
        unsubscribedAt: null
      });

      // Log activity on lead, company, or franchisee timeline
      if (targetDocId) {
        try {
          await db.collection(resolvedColName).doc(targetDocId).collection('activity').add({
            type: 'Email',
            date: nowStr,
            notes: `Outbound campaign email resent (Wave ${nextWave}): '${compiledSubject}'${Array.isArray(campaignData.attachments) && campaignData.attachments.length > 0 ? ` with ${campaignData.attachments.length} attachment(s) (${campaignData.attachments.map((a: any) => a.name).join(', ')})` : ''}. Status: ${status === 'bounced' ? `Bounced${isRealBounced ? ` (Error: ${errorMessage})` : ' (Hard)'}` : 'Delivered (Outlook MailPlus network)'}.`,
            author: campaignData.senderName || 'Outbound Campaign Engine'
          });

          await logEmailServer(targetDocId, {
            subject: compiledSubject,
            bodyHtml: finalHtml,
            sentAt: nowStr,
            sender: leadSenderEmail,
            recipient: parentDel.leadEmail,
            status,
            campaignId,
            attachments: Array.isArray(campaignData.attachments) && campaignData.attachments.length > 0 ? campaignData.attachments : undefined
          }, resolvedColName);
        } catch (actErr) {
          console.error(`[Resend Engine] Error logging activity for target ${targetDocId}:`, actErr);
        }
      }

      totalSent++;
      if (status === 'delivered') {
        totalDelivered++;
      } else {
        totalBounced++;
      }
    }

    // 5. Update Campaign record with wave metadata & incremented metrics
    const waveSummary = {
      waveNumber: nextWave,
      sentAt: nowStr,
      subject: finalSubjectTemplate,
      totalSent,
      totalDelivered,
      totalBounced
    };

    await campaignRef.update({
      resendWaves: FieldValue.arrayUnion(waveSummary),
      resendCount: FieldValue.increment(1),
      lastResentAt: nowStr,
      'metrics.sent': FieldValue.increment(totalSent),
      'metrics.delivered': FieldValue.increment(totalDelivered),
      'metrics.bounced': FieldValue.increment(totalBounced)
    });

    return NextResponse.json({
      success: true,
      message: `Successfully resent campaign email to ${totalDelivered} unopened recipient(s).`,
      waveNumber: nextWave,
      metrics: {
        sent: totalSent,
        delivered: totalDelivered,
        bounced: totalBounced
      }
    });

  } catch (error: any) {
    console.error('Error executing campaign resend:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'Failed to dispatch resend campaign.' },
      { status: 500 }
    );
  }
}
