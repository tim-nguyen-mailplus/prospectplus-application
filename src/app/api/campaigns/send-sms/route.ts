import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendSms } from '@/services/sms-service';
import { replaceTemplatePlaceholders } from '@/lib/template-replacer';
import { encryptLeadId } from '@/lib/localmile-security';
import { requireUser } from '@/lib/api-auth';

const db = getFirestore(adminApp);

export async function POST(request: Request) {
  try {
    const authResult = await requireUser(request, {
      allowedRoles: [
        'super user',
        'admin',
        'Outbound Admin',
        'Data Admin',
        'Marketing Manager',
        'Sales Manager',
        'Operations',
        'Field Sales Admin',
        'Lead Gen Admin'
      ],
      actionKey: 'sms:campaign',
      campaignHourlyLimit: 120
    });

    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }
    const authUser = authResult.user;

    const body = await request.json();
    const { campaignId, forceResend } = body;

    if (!campaignId) {
      return NextResponse.json(
        { success: false, message: 'Missing campaignId parameter.' },
        { status: 400 }
      );
    }

    const result = await executeSmsCampaignSend(
      campaignId,
      authUser.activeRole || authUser.role,
      { forceResend }
    );

    return NextResponse.json(result, { status: result.success ? 200 : 500 });
  } catch (error: any) {
    console.error('Error in /api/campaigns/send-sms:', error);
    return NextResponse.json(
      { success: false, message: error.message || 'System failure compiling SMS campaign.' },
      { status: 500 }
    );
  }
}

/**
 * Core SMS campaign execution engine with concurrent batching (5 at a time),
 * idempotency deduplication, and error handling.
 */
export async function executeSmsCampaignSend(
  campaignId: string,
  callerRole: string = 'admin',
  options?: { forceResend?: boolean }
): Promise<{ success: boolean; message: string; metrics: { sent: number; delivered: number; bounced: number; skipped?: number } }> {
  const campaignRef = db.collection('marketing_campaigns').doc(campaignId);
  const nowStr = new Date().toISOString();
  let totalSent = 0;
  let totalDelivered = 0;
  let totalBounced = 0;
  let totalSkipped = 0;

  try {
    // 1. Fetch Campaign
    const campaignDoc = await campaignRef.get();
    if (!campaignDoc.exists) {
      return { success: false, message: `Campaign not found: ${campaignId}`, metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    const campaignData = campaignDoc.data();
    if (!campaignData) {
      return { success: false, message: 'Campaign document is empty.', metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    if (campaignData.campaignType !== 'sms') {
      return { success: false, message: 'Campaign is not an SMS campaign.', metrics: { sent: 0, delivered: 0, bounced: 0 } };
    }

    // Mark as sending
    await campaignRef.update({ status: 'sending', dispatchStartedAt: nowStr, updatedAt: nowStr });

    const smsMessageTemplate = campaignData.smsMessage || '';

    // Fetch users for Account Manager mapping & Franchisee matching
    const usersSnap = await db.collection('users').get();
    const userMap = new Map<string, any>();
    const userByEmail = new Map<string, any>();
    const userByFranName = new Map<string, any>();
    const userByFranId = new Map<string, any>();

    usersSnap.docs.forEach(doc => {
      const uData = doc.data() || {};
      const uName = (uData.displayName || uData.name || `${uData.firstName || ''} ${uData.lastName || ''}`).trim().toLowerCase();
      if (uName) userMap.set(uName, uData);
      const email = (uData.email || '').trim().toLowerCase();
      if (email) userByEmail.set(email, uData);
      if (uData.franchisee) userByFranName.set(String(uData.franchisee).trim().toLowerCase(), uData);
      if (uData.franchiseeId) userByFranId.set(String(uData.franchiseeId).trim(), uData);
      if (uData.franchiseeInternalId) userByFranId.set(String(uData.franchiseeInternalId).trim(), uData);
    });

    // 2. Fetch targets based on filters
    const targetAudience = campaignData.targetAudience || 'leads';
    const filters = campaignData.audienceFilters || {};
    let targetQuery: any;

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
        targetQuery = targetQuery.where('franchisee', '==', filters.franchisee);
      }
      if (filters.salesRepAssigned) {
        targetQuery = targetQuery.where('salesRepAssigned', '==', filters.salesRepAssigned);
      }
      if (filters.customerCampaign) {
        targetQuery = targetQuery.where('campaign', '==', filters.customerCampaign);
      }
    }

    const targetSnapshotRaw = await targetQuery.get();

    // In-memory filtering for complex fields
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

    // Idempotency: Query existing deliveries for this campaign
    const existingDeliveriesSnap = await db.collection('campaign_deliveries')
      .where('campaignId', '==', campaignId)
      .get();

    const alreadySentPhones = new Set<string>();
    if (!options?.forceResend) {
      existingDeliveriesSnap.docs.forEach(d => {
        const phone = (d.data().leadPhone || '').replace(/\D/g, '');
        if (phone) alreadySentPhones.add(phone);
        const st = d.data().status;
        if (st === 'delivered') totalDelivered++;
        else if (st === 'bounced') totalBounced++;
      });
      totalSent = existingDeliveriesSnap.size;
    }

    interface PreparedSmsTask {
      docId: string;
      docData: any;
      docSnap: any;
      companyName: string;
      salesRepAssigned: string;
      rec: { email: string; name: string; phone: string; contactId?: string };
      compiledBody: string;
      deliveryId: string;
      deliveryRef: FirebaseFirestore.DocumentReference;
    }

    const tasks: PreparedSmsTask[] = [];

    // Compile recipients & templates beforehand
    for (const docSnap of targetDocs) {
      const docId = docSnap.id;
      const docData = docSnap.data();
      const companyName = targetAudience === 'franchisees' ? (docData.name || 'Unknown Company') : (docData.companyName || 'Unknown Company');
      const salesRepAssigned = docData.salesRepAssigned || 'Sales Representative';

      const recipients: { email: string; name: string; phone: string; contactId?: string }[] = [];

      if (targetAudience === 'franchisees') {
        let phone = docData.mobile || docData.phone || '';
        const email = docData.email || '';
        const fName = (docData.name || '').trim().toLowerCase();
        const fInternalId = docData.internalId || docSnap.id;

        if (!phone) {
          let matchedUser = null;
          if (docData.currentOwnerUserId) matchedUser = userMap.get(docData.currentOwnerUserId.toLowerCase());
          if (!matchedUser && email) matchedUser = userByEmail.get(email.toLowerCase());
          if (!matchedUser && fName) matchedUser = userByFranName.get(fName);
          if (!matchedUser && fInternalId) matchedUser = userByFranId.get(String(fInternalId));
          if (matchedUser) {
            phone = matchedUser.mobileNumber || matchedUser.mobile || matchedUser.phoneNumber || matchedUser.phone || '';
          }
        }

        if (phone) {
          recipients.push({ email, name: docData.mainContact || docData.name || 'Franchisee', phone });
        }
      } else {
        const contactsSnap = await docSnap.ref.collection('contacts').get();

        if (!contactsSnap.empty) {
          contactsSnap.forEach((contactDoc: any) => {
            const cData = contactDoc.data();
            const email = cData.email;
            const phone = cData.phone || cData.mobile;
            const name = cData.name || 'Valued Customer';
            
            if (phone && cData.sendEmail !== 'no' && !cData.optedOut) {
              recipients.push({ email: email || '', name, phone, contactId: contactDoc.id });
            }
          });
        } else {
          const phone = docData.customerPhone || docData.mobile;
          const email = docData.customerServiceEmail;
          if (phone) {
            recipients.push({ email: email || '', name: docData.companyName || 'Valued Customer', phone });
          }
        }
      }

      for (const rec of recipients) {
        const emailLower = (rec.email || '').toLowerCase().trim();
        const cleanPhone = (rec.phone || '').replace(/\D/g, '');

        if (emailLower && suppressedEmails.has(emailLower)) {
          totalSkipped++;
          continue;
        }

        if (cleanPhone && alreadySentPhones.has(cleanPhone)) {
          console.log(`[executeSmsCampaignSend] Skipping duplicate recipient: ${rec.phone} (already sent)`);
          totalSkipped++;
          continue;
        }

        const deliveryRef = db.collection('campaign_deliveries').doc();
        const deliveryId = deliveryRef.id;

        const amName = docData.accountManagerAssigned || docData.salesRepAssigned || salesRepAssigned || '';
        let amMobile = '';
        let amEmail = '';
        let amCalendly = docData.salesRepAssignedCalendlyLink || '';
        if (amName) {
          const matchedUser = userMap.get(amName.trim().toLowerCase());
          if (matchedUser) {
            amMobile = matchedUser.mobileNumber || matchedUser.mobile || matchedUser.phoneNumber || matchedUser.phone || matchedUser.aircallPhoneNumber || '';
            amEmail = matchedUser.email || '';
            amCalendly = amCalendly || matchedUser.calendlyLink || matchedUser.calendly || '';
          }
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
            // Keep original
          }
        }

        const contactFirstName = (rec.name || 'Valued Customer').split(' ')[0];
        const scfLink = docData.dynamicScfUrl || (docSnap.id ? `https://prospectplus.com.au/scf/${encryptLeadId(docSnap.id)}` : '');
        const sofPublicLink = docData.sofLink || (docData as any).standingOrderFormLink || (docSnap.id ? `https://prospectplus.com.au/sof/${encryptLeadId(docSnap.id)}` : '');
        const localMileLink = docData.localMileRegistrationLink || (docSnap.id ? `https://prospectplus.com.au/localmile-registration/${encryptLeadId(docSnap.id)}` : '');

        const compiledBody = replaceTemplatePlaceholders(smsMessageTemplate, {
          lead: { ...docData, id: docSnap.id },
          contact: {
            name: rec.name,
            firstName: contactFirstName,
            email: rec.email,
            phone: rec.phone
          },
          accountManager: {
            name: amName,
            mobile: amMobile,
            email: amEmail,
            calendly: amCalendly
          },
          salesRep: salesRepAssigned,
          franchisee: {
            name: docData.franchisee || '',
            mainContact: docData.mainContact || '',
            email: docData.email || '',
            mobile: docData.mobile || ''
          },
          scheduledServiceDate,
          customLinks: {
            bookingUrlId: docData.bookingUrlId || '',
            generalBookingUrlId: docData.generalBookingUrlId || '',
            scfLink,
            sofLink: sofPublicLink,
            localMileLink
          }
        });

        tasks.push({
          docId,
          docData,
          docSnap,
          companyName,
          salesRepAssigned,
          rec,
          compiledBody,
          deliveryId,
          deliveryRef
        });
      }
    }

    console.log(`[executeSmsCampaignSend] Ready to process ${tasks.length} new recipients (Batch size 5). Previously sent: ${alreadySentPhones.size}.`);

    // 3. Concurrently process in batches of 5
    const BATCH_SIZE = 5;
    for (let i = 0; i < tasks.length; i += BATCH_SIZE) {
      const chunk = tasks.slice(i, i + BATCH_SIZE);
      await Promise.all(chunk.map(async (task) => {
        try {
          const sendResult = await sendSms(task.rec.phone, task.compiledBody, callerRole);

          let status = 'delivered';
          let errorMessage = '';

          if (!sendResult.success) {
            status = 'bounced';
            errorMessage = sendResult.message || 'SMS Transmission failed.';
            console.log(`[Bulk SMS Campaign] SMS failed to: ${task.rec.phone} Error: ${errorMessage}`);
          } else {
            console.log(`[Bulk SMS Campaign] SMS dispatched to: ${task.rec.phone}`);
          }

          const isBounced = status === 'bounced';

          await task.deliveryRef.set({
            id: task.deliveryId,
            campaignId,
            leadId: targetAudience === 'leads' ? task.docId : null,
            franchiseeId: targetAudience === 'franchisees' ? task.docId : null,
            contactId: task.rec.contactId || null,
            leadEmail: task.rec.email,
            leadPhone: task.rec.phone,
            leadName: task.rec.name,
            companyName: task.companyName,
            salesRepName: task.salesRepAssigned,
            sentAt: nowStr,
            status,
            bounceType: isBounced ? 'hard' : null,
            type: 'sms'
          });

          await task.docSnap.ref.collection('activity').add({
            type: 'SMS',
            date: nowStr,
            notes: `Outbound campaign SMS sent: '${campaignData.name}'. Status: ${status === 'bounced' ? 'Failed (' + errorMessage + ')' : 'Delivered'}.`,
            author: 'Outbound Campaign Engine'
          }).catch((err: any) => console.warn('Activity write error:', err));

          totalSent++;
          if (status === 'delivered') totalDelivered++;
          else totalBounced++;
        } catch (itemErr: any) {
          console.error(`[Bulk SMS] Error sending to ${task.rec.phone}:`, itemErr);
          totalSent++;
          totalBounced++;
        }
      }));
    }

    // 4. Update Campaign record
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
      message: `SMS Campaign dispatched successfully. Processed ${totalSent} recipient(s).`,
      metrics: {
        sent: totalSent,
        delivered: totalDelivered,
        bounced: totalBounced,
        skipped: totalSkipped
      }
    };

  } catch (fatalErr: any) {
    console.error(`[executeSmsCampaignSend] Fatal failure for campaign ${campaignId}:`, fatalErr);
    await campaignRef.update({
      status: 'failed',
      lastError: fatalErr.message || 'Fatal execution error',
      updatedAt: nowStr
    }).catch(() => {});

    return {
      success: false,
      message: fatalErr.message || 'System failure compiling SMS campaign.',
      metrics: {
        sent: totalSent,
        delivered: totalDelivered,
        bounced: totalBounced,
        skipped: totalSkipped
      }
    };
  }
}
