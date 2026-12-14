'use server';

import { adminDb, duplicateLeadToCompaniesServer } from '@/services/firebase-server';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';
import { validateABN } from '@/lib/utils';
import { isMailPlusHeadOfficePhone } from '@/lib/phone-utils';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { syncPmpoToLocalMileServer } from '@/services/localmile-sync-server';
import { CLEAR_CANCELLATION_FIELDS } from '@/lib/scheduled-cancellation-helper';

async function getAdminLeadOrCompanyRef(leadId: string) {
  let ref = adminDb.collection('companies').doc(leadId);
  let snap = await ref.get();
  if (snap.exists) return { ref, snap, collectionName: 'companies' as const };
  ref = adminDb.collection('leads').doc(leadId);
  snap = await ref.get();
  return { ref, snap, collectionName: (snap.exists ? 'leads' : 'companies') as 'leads' | 'companies' };
}

export async function acceptScfAction(leadId: string, scfId: string) {
  try {
    const { ref: leadRef, snap: leadSnap, collectionName } = await getAdminLeadOrCompanyRef(leadId);
    
    if (!leadSnap.exists) {
      return { success: false, message: 'Lead or company details not found.' };
    }

    let scfDocRef = adminDb.collection(collectionName).doc(leadId).collection('scfs').doc(scfId);
    let scfDocSnap = await scfDocRef.get();
    if (!scfDocSnap.exists) {
      const altCol = collectionName === 'companies' ? 'leads' : 'companies';
      const altScfRef = adminDb.collection(altCol).doc(leadId).collection('scfs').doc(scfId);
      const altScfSnap = await altScfRef.get();
      if (altScfSnap.exists) {
        scfDocRef = altScfRef;
        scfDocSnap = altScfSnap;
      }
    }

    if (scfDocSnap.exists) {
      const scfData = scfDocSnap.data();
      const status = scfData?.status || '';
      if (status === 'Accepted' || status === 'Signed' || !!scfData?.acceptedAt || !!scfData?.signedAt) {
        return { success: true, message: 'SCF has already been accepted.' };
      }
    }
    
    const leadData = leadSnap.data();
    const abn = leadData?.abn || '';
    const cleanedAbn = abn.replace(/\s+/g, '').replace(/-/g, '');
    
    if (!validateABN(cleanedAbn)) {
      return { success: false, message: 'A valid 11-digit Australian Business Number (ABN) is required in the Details section before accepting.' };
    }
    
    const nowStr = new Date().toISOString();
    await scfDocRef.update({
      status: 'Accepted',
      acceptedAt: nowStr,
      termsAccepted: true,
      termsAcceptedAt: nowStr,
      updatedAt: nowStr
    });

    // Auto-cancel all other existing SCFs for this lead or company so only this accepted SCF is active
    try {
      const allScfsSnap = await adminDb.collection(collectionName).doc(leadId).collection('scfs').get();
      const altCol = collectionName === 'companies' ? 'leads' : 'companies';
      const altScfsSnap = await adminDb.collection(altCol).doc(leadId).collection('scfs').get();
      const allDocs = [...allScfsSnap.docs, ...altScfsSnap.docs];
      const seenIds = new Set<string>();

      for (const d of allDocs) {
        if (d.id === scfId || seenIds.has(d.id)) continue;
        seenIds.add(d.id);
        const dData = d.data();
        if (dData.status !== 'Cancelled') {
          await d.ref.update({
            status: 'Cancelled',
            cancelledAt: nowStr,
            cancelledReason: `Superseded by accepted SCF (${scfId})`,
            supersededByScfId: scfId,
            updatedAt: nowStr
          }).catch(err => console.warn(`Failed to cancel other SCF ${d.id}:`, err));
        }
      }
    } catch (cancelErr) {
      console.warn(`[acceptScfAction] Error auto-cancelling other SCFs for ${leadId}:`, cancelErr);
    }
    
    if (leadSnap.exists) {
      const leadData = leadSnap.data();
      
      // Guard against calling NetSuite APIs for leads that are not synced yet with NetSuite
      const isSyncedWithNetSuite = (leadData?.syncedWithNetSuite === true || collectionName === 'companies' || /^\d+$/.test(String(leadId))) && Boolean(leadData?.internalid || leadData?.netsuiteId || /^\d+$/.test(String(leadId)));

      if (isSyncedWithNetSuite) {
        const commRegId = leadData?.commRegId || "";
        const scfUserEmail = String(
          (scfDocSnap.exists ? scfDocSnap.data()?.recipientEmail : '') ||
          leadData?.customerEmail ||
          leadData?.customerServiceEmail ||
          ''
        ).trim();
        const payload1 = {
          operation: "signCustomerSCF",
          requestParams: {
            comRegId: commRegId,
            ...(scfUserEmail ? { userEmail: scfUserEmail } : {}),
          }
        };
        const nsUrl1 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc&requestData=${encodeURIComponent(JSON.stringify(payload1))}${scfUserEmail ? `&userEmail=${encodeURIComponent(scfUserEmail)}` : ''}`;
        
        try {
          console.log(`[SCF Accept] Calling NetSuite Script 1900 for Lead ${leadId} with commRegId: ${commRegId}...`);
          const response1 = await fetch(nsUrl1, { method: "GET" });
          const text1 = await response1.text();
          console.log(`[SCF Accept] NetSuite Script 1900 Response Status: ${response1.status}`);
          
          const isScript1900Success = response1.ok && (
            text1.includes('Commencement Register signed successfully.') || 
            text1.includes('comRegId') || 
            text1.includes('scriptlet.nl')
          );

          if (isScript1900Success) {
            console.log(`[SCF Accept] Commencement Register signed! Calling NetSuite Script 2514 (Sign Up Outcome)...`);
            
            const salesRep = leadData?.accountManagerAssigned || '';
            const leadInternalId = leadData?.internalid || leadData?.netsuiteId || leadId;
            const nsUrl2 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2514&deploy=1&compid=1048144&ns-at=AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg&salesRep=${encodeURIComponent(salesRep)}&outcome=${encodeURIComponent('Sign Up')}&leadId=${encodeURIComponent(leadInternalId)}`;
            
            const response2 = await fetch(nsUrl2, { method: "GET" });
            console.log(`[SCF Accept] NetSuite Script 2514 Response Status: ${response2.status}`);

            // If LPO process lead, also sync NetSuite Scriptlets 1900 & 2514 for all child leads
            const isLpoProcess = Boolean(
              leadData?.isParentLead ||
              leadData?.bucket === 'lpo_network' ||
              leadData?.source === 'LPO Lead Conversion' ||
              leadData?.leadSource === 'LPO Expressions of Interest'
            );

            if (isLpoProcess) {
              try {
                const childSnaps = await adminDb.collection('leads').where('parentLeadId', '==', leadId).get();
                for (const cDoc of childSnaps.docs) {
                  const cData = cDoc.data();
                  const cNsId = cData.internalid || cData.netsuiteId || (cDoc.id && /^\d+$/.test(cDoc.id) ? cDoc.id : null);
                  if (cNsId) {
                    if (cData.commRegId) {
                      const cPayload1 = {
                        operation: "signCustomerSCF",
                        requestParams: {
                          comRegId: cData.commRegId,
                          ...(scfUserEmail ? { userEmail: scfUserEmail } : {}),
                        }
                      };
                      const cNsUrl1 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc&requestData=${encodeURIComponent(JSON.stringify(cPayload1))}${scfUserEmail ? `&userEmail=${encodeURIComponent(scfUserEmail)}` : ''}`;
                      await fetch(cNsUrl1, { method: "GET" }).catch(err => console.error(`Child Script 1900 error (${cDoc.id}):`, err));
                    }
                    const cNsUrl2 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2514&deploy=1&compid=1048144&ns-at=AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg&salesRep=${encodeURIComponent(salesRep)}&outcome=${encodeURIComponent('Sign Up')}&leadId=${encodeURIComponent(cNsId)}`;
                    await fetch(cNsUrl2, { method: "GET" }).catch(err => console.error(`Child Script 2514 error (${cDoc.id}):`, err));
                  }
                }
              } catch (childSyncErr) {
                console.warn('[SCF Accept] Error syncing child leads with NetSuite API 1900/2514:', childSyncErr);
              }
            }
          }
        } catch (nsErr) {
          console.error(`[SCF Accept] Error calling NetSuite scriptlets:`, nsErr);
        }
      } else {
        console.log(`[SCF Accept] Lead ${leadId} is not synced with NetSuite (syncedWithNetSuite: ${leadData?.syncedWithNetSuite}). Skipping NetSuite Scriptlets 1900 & 2514.`);
      }

      // Extract accepted SCF services & products
      const acceptedScfData = scfDocSnap.exists ? scfDocSnap.data() : null;
      const acceptedServices = acceptedScfData?.services || [];
      const acceptedProducts = acceptedScfData?.products || [];
      const rawScfStartDate = acceptedScfData?.startDate || '';

      const todayStr = new Date().toISOString().split('T')[0];
      let effectiveDateStr = todayStr;
      if (rawScfStartDate) {
        if (typeof rawScfStartDate === 'object' && rawScfStartDate && '_seconds' in rawScfStartDate) {
          effectiveDateStr = new Date(rawScfStartDate._seconds * 1000).toISOString().split('T')[0];
        } else if (typeof rawScfStartDate === 'string' && rawScfStartDate.trim()) {
          try {
            effectiveDateStr = new Date(rawScfStartDate).toISOString().split('T')[0];
          } catch (e) {
            effectiveDateStr = todayStr;
          }
        }
      }

      const isFutureEffectiveDate = Boolean(effectiveDateStr && effectiveDateStr > todayStr);

      // Status update in Firestore
      const currentStatus = leadData?.status || leadData?.customerStatus || '';
      const isCompanyDoc = collectionName === 'companies';
      const isAlreadySigned = ['Signed', 'Customer', 'Won', 'Signed Customer'].includes(currentStatus);
      const isLostCustomer = ['Lost', 'Lost Customer'].includes(currentStatus) || currentStatus.toLowerCase().includes('lost');

      const statusUpdates: any = {
        scfAcceptedAt: nowStr,
        tncAcceptedAt: leadData?.tncAcceptedAt || nowStr,
        termsAccepted: true,
        termsAcceptedAt: leadData?.termsAcceptedAt || nowStr,
        emailTermsAcceptedAt: leadData?.emailTermsAcceptedAt || nowStr,
        updatedAt: nowStr
      };

      if (isCompanyDoc) {
        if (isLostCustomer || currentStatus === 'Quote Accepted' || currentStatus === 'Quote Sent' || !isAlreadySigned) {
          // Re-signed lost/inactive customer or company in quotes status: immediately restore to Signed
          statusUpdates.status = 'Signed';
          statusUpdates.customerStatus = 'Signed';
        }
        // Clear any prior/scheduled cancellation fields when an existing company accepts a new/resell SCF
        const hasAnyCancellationState = Boolean(
          isLostCustomer ||
          leadData?.scheduledCancellation ||
          leadData?.cancellationRequested ||
          leadData?.cancellationDate ||
          leadData?.cancellationdate ||
          leadData?.cancellationProcessedAt ||
          leadData?.serviceCancelledOnDate ||
          leadData?.cancellationTheme ||
          leadData?.cancellationReason
        );
        if (hasAnyCancellationState) {
          Object.assign(statusUpdates, CLEAR_CANCELLATION_FIELDS);
        }
        // If already Signed/Won/Customer, preserve status and do not overwrite with Quote Accepted
      } else if (!isAlreadySigned) {
        statusUpdates.status = 'Quote Accepted';
        statusUpdates.customerStatus = 'Quote Accepted';
      }

      let resolvedAccountType = acceptedScfData?.accountType;
      if (resolvedAccountType === 'Standard') resolvedAccountType = 'BAU';
      if (resolvedAccountType === 'Corporate' || resolvedAccountType === 'Multisite') resolvedAccountType = 'Corporate / Multisite';
      if (!resolvedAccountType) {
        const isOutbound = leadData?.wasOutbound === true || leadData?.originalBucket?.toLowerCase() === 'outbound' || leadData?.bucket?.toLowerCase() === 'outbound' || !!leadData?.dialerAssigned;
        if (isOutbound) {
          resolvedAccountType = 'J2';
        }
      }

      if (resolvedAccountType) {
        statusUpdates.accountType = resolvedAccountType;
        if (resolvedAccountType === 'Corporate / Multisite') {
          statusUpdates.selectedServiceOption = 'corporate';
        }
      }

      // Archive current live services into serviceHistory before applying changes
      const currentServices = leadData?.services || [];
      const currentHistory = leadData?.serviceHistory || [];

      if (acceptedServices.length > 0 && currentServices.length > 0) {
        const historyRecord = {
          services: currentServices,
          products: leadData?.products || [],
          replacedAt: nowStr,
          replacedBy: 'Customer (SCF Acceptance)',
          scfId: scfId,
          effectiveDate: effectiveDateStr
        };
        statusUpdates.serviceHistory = [historyRecord, ...currentHistory];
      }

      if (isFutureEffectiveDate && acceptedServices.length > 0) {
        statusUpdates.scheduledServiceChange = {
          effectiveDate: effectiveDateStr,
          services: acceptedServices,
          products: acceptedProducts,
          scfId: scfId,
          createdAt: nowStr
        };
        console.log(`[SCF Accept] Staged future service change for lead ${leadId} effective on ${effectiveDateStr}.`);
      } else if (acceptedServices.length > 0) {
        statusUpdates.services = acceptedServices;
        if (acceptedProducts.length > 0) {
          statusUpdates.products = acceptedProducts;
        }
        statusUpdates.scheduledServiceChange = null;
        console.log(`[SCF Accept] Updated live services for lead ${leadId} immediately.`);

        // Sync PMPO service to LocalMile scheduled_jobs for immediate effective dates
        const syncRes = await syncPmpoToLocalMileServer(leadId, leadData, acceptedServices, effectiveDateStr);
        if (!syncRes.success) {
          console.error(`[SCF Accept] LocalMile PMPO scheduled_jobs sync failed for ${leadId}:`, syncRes.message);
          try {
            await leadRef.collection('activity').add({
              type: 'Update',
              notes: `Warning: Failed to sync PMPO schedule to LocalMile Plus (${syncRes.message || 'Unknown error'}).`,
              author: 'System (SCF Acceptance)',
              createdAt: nowStr,
              date: nowStr
            });
          } catch (actLogErr) {
            console.warn('[SCF Accept] Could not log LocalMile sync failure activity:', actLogErr);
          }
        }
      }

      await leadRef.update(statusUpdates);

      // Log activity note on the lead or company
      try {
        let activityNote = 'Quote / SCF accepted online by customer.';
        if (isCompanyDoc) {
          if (isLostCustomer || currentStatus === 'Quote Accepted' || currentStatus === 'Quote Sent') {
            activityNote = `Customer successfully re-signed and reactivated via accepted Quote / SCF. Status set to Signed (effective: ${effectiveDateStr}).`;
          } else {
            activityNote = `Quote / SCF accepted online by customer. Services updated (effective: ${effectiveDateStr}).`;
          }
        } else {
          activityNote = 'Quote / SCF accepted online by customer. Status updated to Quote Accepted.';
        }

        await leadRef.collection('activity').add({
          type: 'StatusChange',
          notes: activityNote,
          author: 'Customer (Online Acceptance)',
          createdAt: nowStr,
          date: nowStr
        });
      } catch (actErr) {
        console.warn('[SCF Accept] Could not log activity note:', actErr);
      }

      // Propagate Quote Accepted status to all child leads if this is part of the LPO process
      const isLpoProcessLead = Boolean(
        leadData?.isParentLead ||
        leadData?.bucket === 'lpo_network' ||
        leadData?.source === 'LPO Lead Conversion' ||
        leadData?.leadSource === 'LPO Expressions of Interest'
      );

      if (isLpoProcessLead) {
        // 1. Sync Quote Accepted status to all Child Leads where parentLeadId == leadId
        const childSnap = await adminDb.collection('leads').where('parentLeadId', '==', leadId).get();
        if (!childSnap.empty) {
          const batch = adminDb.batch();
          childSnap.docs.forEach((docSnap) => {
            batch.update(docSnap.ref, {
              status: 'Quote Accepted',
              customerStatus: 'Quote Accepted',
              scfAcceptedAt: nowStr,
              tncAcceptedAt: nowStr,
              termsAccepted: true,
              termsAcceptedAt: nowStr,
              emailTermsAcceptedAt: nowStr,
              updatedAt: nowStr
            });
          });
          await batch.commit();
          console.log(`[SCF Accept] Synchronized 'Quote Accepted' status to ${childSnap.size} child leads for parent ${leadId}.`);
        }

        // 2. Sync status to corresponding lpo_leads document
        const lpoSnap = await adminDb.collection('lpo_leads').where('createdParentLeadId', '==', leadId).get();
        if (!lpoSnap.empty) {
          for (const lpoDoc of lpoSnap.docs) {
            await lpoDoc.ref.update({ status: 'SCF Accepted', updatedAt: nowStr });
            await lpoDoc.ref.collection('activity').add({
              type: 'StatusChange',
              notes: `Quote / SCF accepted by customer. Synchronized 'Quote Accepted' to parent lead (${leadId}) and all child leads.`,
              author: 'Customer (Online Acceptance)',
              createdAt: nowStr
            });
          }
        }
      }
    }

    // Send email to Franchisee & Account Manager (or Resell Processor for Resell SCFs)
    try {
      let scfSnap = await adminDb.collection('companies').doc(leadId).collection('scfs').doc(scfId).get();
      if (!scfSnap.exists) {
        scfSnap = await adminDb.collection('leads').doc(leadId).collection('scfs').doc(scfId).get();
      }
      const scfDataObj = scfSnap.exists ? scfSnap.data() : null;
      const isResellScf = Boolean(scfDataObj?.isResell || collectionName === 'companies');

      const resellProcessorEmail = scfDataObj?.createdByEmail || '';
      const resellProcessorName = scfDataObj?.createdByName || '';

      const amName = leadData?.accountManagerAssigned || leadData?.salesRepAssigned || '';
      let amEmail = '';
      if (!isResellScf && amName) {
        const usersSnap = await adminDb.collection('users').get();
        const matchedUser = usersSnap.docs.find(doc => {
          const data = doc.data();
          const fullName = `${data.firstName || ''} ${data.lastName || ''}`.trim().toLowerCase();
          return fullName === amName.trim().toLowerCase();
        });
        if (matchedUser) {
          amEmail = matchedUser.data().email || '';
        }
      }
      
      if (!isResellScf && !amEmail && amName) {
        amEmail = `${amName.toLowerCase().trim().replace(/\s+/g, '.')}@mailplus.com.au`;
      }
      
      const senderAmEmail = amEmail || 'info@mailplus.com.au';

      // Look up Franchisee linked with the lead
      const franchiseeKey = leadData?.franchisee || leadData?.franchisee_id || '';
      let franchiseeEmail = '';
      let franchiseeContactName = '';
      let franchiseeTerritoryName = leadData?.franchisee || '';

      if (franchiseeKey) {
        const franchiseeSnap = await adminDb.collection('franchisees').get();
        const matchedFranchisee = franchiseeSnap.docs.find(doc => {
          const d = doc.data();
          return (
            doc.id === String(franchiseeKey) ||
            d.internalId === String(franchiseeKey) ||
            (d.name && d.name.toLowerCase() === String(franchiseeKey).toLowerCase())
          );
        });

        if (matchedFranchisee) {
          const fData = matchedFranchisee.data();
          franchiseeEmail = fData.email || '';
          franchiseeContactName = fData.mainContact || fData.name || '';
          franchiseeTerritoryName = fData.name || franchiseeTerritoryName;
        }
      }

      const recipientEmails = isResellScf
        ? Array.from(new Set([franchiseeEmail, resellProcessorEmail].filter(Boolean))).join(', ')
        : Array.from(new Set([franchiseeEmail, senderAmEmail].filter(Boolean))).join(', ');

      const resolvedCustomFrom = isResellScf
        ? (resellProcessorEmail
            ? (resellProcessorName ? `${resellProcessorName} <${resellProcessorEmail}>` : resellProcessorEmail)
            : 'info@mailplus.com.au')
        : senderAmEmail;

      const ccEmail = 'mailplusit@mailplus.com.au, luke.forbes@mailplus.com.au';

      // Extract Contact Details
      let contactName = 'Customer';
      let contactEmail = leadData?.customerEmail || leadData?.customerServiceEmail || '';
      let contactPhone = leadData?.customerPhone || '';
      const contactsSnap = await leadRef.collection('contacts').get();
      if (!contactsSnap.empty) {
        const contactData = contactsSnap.docs[0].data();
        contactName = contactData.name || contactName;
        contactEmail = contactData.email || contactEmail;
        contactPhone = contactData.phone || contactPhone;
      }

      // Address Details
      const street = leadData?.address?.street || leadData?.street || 'N/A';
      const city = leadData?.address?.city || leadData?.city || 'N/A';
      const state = leadData?.address?.state || leadData?.state || 'N/A';
      const zip = leadData?.address?.zip || leadData?.zip || 'N/A';
      const formattedAddress = `${street}, ${city} ${state} ${zip}`;

      // Services & Scheduled Start Date
      const servicesList: Array<{ name: string; frequency?: string[]; rate?: number }> = scfDataObj?.services || leadData?.services || [];
      
      let rawStartDate = scfDataObj?.startDate || leadData?.startDate || '';
      if (typeof rawStartDate === 'object' && rawStartDate && '_seconds' in rawStartDate) {
        rawStartDate = new Date(rawStartDate._seconds * 1000).toISOString();
      }
      const formattedStartDate = rawStartDate ? new Date(rawStartDate).toLocaleDateString('en-AU', {
        timeZone: 'Australia/Sydney',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric'
      }) : 'To be confirmed';

      const prospectPlusId = leadData?.prospectPlusId || leadId;
      const companyName = leadData?.companyName || 'Lead';
      const subject = `SCF Accepted - ${companyName} (${franchiseeTerritoryName})`;
      const baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
      const leadLink = collectionName === 'companies' ? `${baseUrl}/companies/${leadId}` : `${baseUrl}/leads/${leadId}`;

      const servicesRowsHtml = servicesList.length > 0
        ? servicesList.map(s => {
            const freqStr = Array.isArray(s.frequency) ? s.frequency.join(', ') : (s.frequency || 'N/A');
            const rateStr = s.rate ? `A$${s.rate.toFixed(2)}` : 'N/A';
            return `
              <tr>
                <td style="padding: 8px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600; color: #2d3748;">${s.name}</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #4a5568;">${freqStr}</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #edf2f7; font-size: 13px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #2d3748; font-weight: 600; text-align: right;">${rateStr}</td>
              </tr>
            `;
          }).join('')
        : `<tr><td colspan="3" style="padding: 10px; text-align: center; color: #718096; font-size: 13px;">No specific services listed</td></tr>`;

      const emailHtml = `
<table width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
  <tr>
    <td align="center">
      <table align="center" width="600" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; border-collapse: separate; overflow: hidden;">
        <!-- Banner -->
        <tr>
          <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
            <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
          </td>
        </tr>
        <!-- Content Area -->
        <tr>
          <td style="padding: 30px 30px 20px 30px; font-family: 'Inter', system-ui, -apple-system, sans-serif; color: #2d3748; font-size: 15px; line-height: 1.6;">
            <!-- Top Right Corner ID -->
            <table width="100%" cellpadding="0" cellspacing="0" border="0">
              <tr>
                <td align="right" style="font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; padding-bottom: 15px;">
                  Prospect+ ID: ${prospectPlusId}
                </td>
              </tr>
            </table>
            
            <h2 style="margin-top: 0; margin-bottom: 15px; font-size: 20px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Service Commencement Form Accepted!</h2>
            <p style="margin: 0 0 15px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Hi ${franchiseeContactName || franchiseeTerritoryName || 'Franchisee'},</p>
            <p style="margin: 0 0 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Great news! The customer <strong>${companyName}</strong> in your territory (<strong>${franchiseeTerritoryName}</strong>) has accepted their Service Commencement Form (SCF).</p>
            
            <!-- Company & Contact Details -->
            <h3 style="margin: 20px 0 10px 0; font-size: 15px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Company & Site Details</h3>
            <table width="100%" cellpadding="8" cellspacing="0" style="border: 1px solid #edf2f7; border-radius: 8px; margin-bottom: 20px; font-size: 13px; border-collapse: separate; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <tr>
                <td style="background-color: #f7fafc; font-weight: 700; width: 140px; border-bottom: 1px solid #edf2f7; color: #4a5568;">Company Name:</td>
                <td style="border-bottom: 1px solid #edf2f7; font-weight: 600; color: #2d3748;">${companyName}</td>
              </tr>
              <tr>
                <td style="background-color: #f7fafc; font-weight: 700; border-bottom: 1px solid #edf2f7; color: #4a5568;">ABN:</td>
                <td style="border-bottom: 1px solid #edf2f7; color: #2d3748;">${leadData?.abn || 'N/A'}</td>
              </tr>
              <tr>
                <td style="background-color: #f7fafc; font-weight: 700; border-bottom: 1px solid #edf2f7; color: #4a5568;">Contact Person:</td>
                <td style="border-bottom: 1px solid #edf2f7; color: #2d3748;">${contactName}</td>
              </tr>
              <tr>
                <td style="background-color: #f7fafc; font-weight: 700; border-bottom: 1px solid #edf2f7; color: #4a5568;">Email:</td>
                <td style="border-bottom: 1px solid #edf2f7; color: #095c7b;">${contactEmail || 'N/A'}</td>
              </tr>
              <tr>
                <td style="background-color: #f7fafc; font-weight: 700; border-bottom: 1px solid #edf2f7; color: #4a5568;">Phone:</td>
                <td style="border-bottom: 1px solid #edf2f7; color: #2d3748;">${contactPhone || 'N/A'}</td>
              </tr>
              <tr>
                <td style="background-color: #f7fafc; font-weight: 700; color: #4a5568;">Site Address:</td>
                <td style="color: #2d3748;">${formattedAddress}</td>
              </tr>
            </table>

            <!-- Scheduled Start Date -->
            <div style="background-color: #e6f4f8; border-left: 4px solid #095c7b; padding: 12px 16px; border-radius: 0 8px 8px 0; margin-bottom: 20px; font-size: 14px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <strong>Scheduled Service Start Date:</strong> <span style="color: #095c7b; font-weight: 700;">${formattedStartDate}</span>
            </div>

            <!-- Service Details -->
            <h3 style="margin: 20px 0 10px 0; font-size: 15px; color: #095c7b; font-weight: 700; font-family: 'Inter', system-ui, -apple-system, sans-serif;">Accepted Services</h3>
            <table width="100%" cellpadding="0" cellspacing="0" style="border: 1px solid #edf2f7; border-radius: 8px; margin-bottom: 25px; border-collapse: separate; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <thead>
                <tr style="background-color: #f7fafc; text-align: left;">
                  <th style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 12px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Service</th>
                  <th style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 12px; font-weight: 700; color: #4a5568; text-transform: uppercase;">Frequency</th>
                  <th style="padding: 10px 12px; border-bottom: 1px solid #edf2f7; font-size: 12px; font-weight: 700; color: #4a5568; text-transform: uppercase; text-align: right;">Rate</th>
                </tr>
              </thead>
              <tbody>
                ${servicesRowsHtml}
              </tbody>
            </table>

            <p style="margin: 0 0 25px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">You can view the lead details in Prospect+ using the button below:</p>

            <table align="center" cellpadding="0" cellspacing="0" border="0" style="margin-bottom: 25px; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
              <tr>
                <td align="center" bgcolor="#095c7b" style="border-radius: 6px;">
                  <a href="${leadLink}" target="_blank" style="display: inline-block; padding: 12px 24px; font-size: 14px; font-weight: bold; color: #ffffff; text-decoration: none; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${collectionName === 'companies' ? 'View Customer in Prospect+' : 'View Lead in Prospect+'}</a>
                </td>
              </tr>
            </table>
          </td>
        </tr>
        <!-- Footer -->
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
              If you no longer wish to receive marketing communications, you can&nbsp;
              <a href="${baseUrl}/unsubscribe" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
      `;
      
      await sendPhysicalEmail({
        to: recipientEmails || 'info@mailplus.com.au',
        customFrom: resolvedCustomFrom,
        cc: ccEmail,
        subject,
        html: emailHtml,
        leadId
      });
    } catch (emailErr) {
      console.error('Error sending SCF acceptance email to Franchisee/AM:', emailErr);
    }

    return { success: true };
  } catch (error: any) {
    console.error('Error accepting SCF:', error);
    return { success: false, message: error.message };
  }
}

export async function updateScfDetailsAction(
  leadId: string, 
  contactId: string | null | undefined, 
  data: {
    abn?: string;
    contactName?: string;
    contactEmail?: string;
    contactPhone?: string;
    customerServiceEmail?: string;
    customerPhone?: string;
    customerEmail?: string;
    accountsPhone?: string;
  },
  scfId?: string
) {
  try {
    if (isMailPlusHeadOfficePhone(data.customerPhone)) {
      return { success: false, message: 'Service Phone cannot be 1300 656 595 (MailPlus Head Office). Please enter the company\'s own contact number.' };
    }
    if (isMailPlusHeadOfficePhone(data.accountsPhone)) {
      return { success: false, message: 'Accounts Phone cannot be 1300 656 595 (MailPlus Head Office). Please enter the company\'s own contact number.' };
    }
    const { ref: leadRef, snap: leadSnap, collectionName } = await getAdminLeadOrCompanyRef(leadId);

    if (scfId) {
      let scfSnap = await adminDb.collection(collectionName).doc(leadId).collection('scfs').doc(scfId).get();
      if (!scfSnap.exists) {
        const altCol = collectionName === 'companies' ? 'leads' : 'companies';
        scfSnap = await adminDb.collection(altCol).doc(leadId).collection('scfs').doc(scfId).get();
      }
      if (scfSnap.exists) {
        const scfData = scfSnap.data();
        const status = scfData?.status || '';
        if (status !== 'Cancelled' && (status === 'Accepted' || status === 'Signed' || status === 'Quote Accepted' || !!scfData?.acceptedAt || !!scfData?.signedAt)) {
          return { success: false, message: 'This Service Commencement Form has been signed or accepted and cannot be edited.' };
        }
      }
    } else {
      let scfsSnap = await adminDb.collection(collectionName).doc(leadId).collection('scfs').get();
      if (scfsSnap.empty) {
        const altCol = collectionName === 'companies' ? 'leads' : 'companies';
        scfsSnap = await adminDb.collection(altCol).doc(leadId).collection('scfs').get();
      }
      const hasAcceptedScf = scfsSnap.docs.some(doc => {
        const d = doc.data();
        if (d.status === 'Cancelled') return false;
        return d.status === 'Accepted' || d.status === 'Signed' || d.status === 'Quote Accepted' || !!d.acceptedAt || !!d.signedAt;
      });
      if (hasAcceptedScf) {
        return { success: false, message: 'This Service Commencement Form has been signed or accepted and cannot be edited.' };
      }
    }

    const leadUpdate: any = {};
    if (data.abn !== undefined) leadUpdate.abn = data.abn;
    if (data.customerServiceEmail !== undefined) leadUpdate.customerServiceEmail = data.customerServiceEmail;
    if (data.customerPhone !== undefined) leadUpdate.customerPhone = data.customerPhone;
    if (data.customerEmail !== undefined) leadUpdate.customerEmail = data.customerEmail;
    if (data.accountsPhone !== undefined) leadUpdate.accountsPhone = data.accountsPhone;
    
    if (Object.keys(leadUpdate).length > 0 && leadSnap.exists) {
      await leadRef.update(leadUpdate);

      // Sync updated fields with NetSuite (Script 1900)
      try {
        const fullLead = leadSnap.data();
        await sendCompanyCustomerUpdateToNetSuite({
          internalId: leadId,
          companyName: fullLead?.companyName || '',
          email: (leadUpdate.customerServiceEmail ?? fullLead?.customerServiceEmail) || '',
          serviceEmail: (leadUpdate.customerServiceEmail ?? fullLead?.customerServiceEmail) || '',
          accountsEmail: (leadUpdate.customerEmail ?? fullLead?.customerEmail) || '',
          phone: (leadUpdate.customerPhone ?? fullLead?.customerPhone) || '',
          accountsPhone: (leadUpdate.accountsPhone ?? fullLead?.accountsPhone) || '',
          website: fullLead?.websiteUrl || '',
          industry: fullLead?.industryCategory || '',
          franchiseeId: fullLead?.franchisee_id || fullLead?.franchisee || '',
          prospectPlusId: leadId,
          abn: (leadUpdate.abn ?? fullLead?.abn) || '',
          userEmail: (leadUpdate.customerServiceEmail ?? fullLead?.customerServiceEmail ?? fullLead?.customerEmail) || undefined,
        });
      } catch (nsErr) {
        console.error('Error syncing SCF details update to NetSuite:', nsErr);
      }
    }

    if (contactId) {
      const contactUpdate: any = {};
      if (data.contactName !== undefined) contactUpdate.name = data.contactName;
      if (data.contactEmail !== undefined) contactUpdate.email = data.contactEmail;
      if (data.contactPhone !== undefined) contactUpdate.phone = data.contactPhone;

      if (Object.keys(contactUpdate).length > 0) {
        const contactRef = adminDb.collection(collectionName).doc(leadId).collection('contacts').doc(contactId);
        const cSnap = await contactRef.get();
        if (cSnap.exists) {
          await contactRef.update(contactUpdate);
        } else {
          const altCol = collectionName === 'companies' ? 'leads' : 'companies';
          await adminDb.collection(altCol).doc(leadId).collection('contacts').doc(contactId).update(contactUpdate).catch(() => {});
        }
      }
    }

    return { success: true };
  } catch (error: any) {
    console.error('Error updating SCF details:', error);
    return { success: false, message: error.message };
  }
}

export interface UploadAndAcceptManualScfParams {
  leadId: string;
  scfId?: string;
  pdfUrl: string;
  pdfName: string;
  acceptedAt: string; // ISO string or YYYY-MM-DD
  signerName?: string;
  signerEmail?: string;
  uploaderName: string;
  uploaderEmail?: string;
  uploaderUid?: string;
  notes?: string;
  acceptanceType?: 'email_acceptance' | 'manual_scf';
  services?: any[];
  effectiveDate?: string;
  retentionStrategy?: string;
  isRetention?: boolean;
}

export async function uploadAndAcceptManualScfAction(params: UploadAndAcceptManualScfParams) {
  try {
    const { 
      leadId, 
      scfId, 
      pdfUrl, 
      pdfName, 
      acceptedAt, 
      signerName, 
      signerEmail, 
      uploaderName, 
      uploaderEmail,
      notes,
      acceptanceType = 'manual_scf',
      services,
      effectiveDate,
      retentionStrategy,
      isRetention
    } = params;

    if (!leadId) {
      return { success: false, message: 'Lead ID is required.' };
    }
    if (!pdfUrl) {
      return { success: false, message: 'Uploaded file URL is required.' };
    }
    if (!acceptedAt) {
      return { success: false, message: 'Terms & Conditions acceptance date is required.' };
    }

    const { ref: leadRef, snap: leadSnap, collectionName } = await getAdminLeadOrCompanyRef(leadId);
    if (!leadSnap.exists) {
      return { success: false, message: 'Lead or company details not found.' };
    }

    const leadData = leadSnap.data();
    const nowStr = new Date().toISOString();
    
    // Normalize acceptedAt into a clean ISO string
    let acceptedAtIso = acceptedAt;
    try {
      acceptedAtIso = new Date(acceptedAt).toISOString();
    } catch {
      acceptedAtIso = nowStr;
    }
    const acceptedDateFormatted = acceptedAtIso.split('T')[0];

    // Determine or create SCF document in subcollection
    let targetScfDocRef: any = null;
    let existingScfData: any = null;

    if (scfId) {
      let docRef = adminDb.collection(collectionName).doc(leadId).collection('scfs').doc(scfId);
      let docSnap = await docRef.get();
      if (!docSnap.exists) {
        const altCol = collectionName === 'companies' ? 'leads' : 'companies';
        const altRef = adminDb.collection(altCol).doc(leadId).collection('scfs').doc(scfId);
        const altSnap = await altRef.get();
        if (altSnap.exists) {
          docRef = altRef;
          docSnap = altSnap;
        }
      }
      if (docSnap.exists) {
        targetScfDocRef = docRef;
        existingScfData = docSnap.data();
      }
    }

    if (!targetScfDocRef) {
      // Create new manual SCF record
      const scfCollection = adminDb.collection(collectionName).doc(leadId).collection('scfs');
      targetScfDocRef = scfCollection.doc();
    }

    const resolvedServices = (services && services.length > 0)
      ? services
      : (existingScfData?.services || leadData?.services || []);

    const scfRecordData: any = {
      status: 'Accepted',
      acceptedAt: acceptedAtIso,
      termsAccepted: true,
      termsAcceptedAt: acceptedAtIso,
      isManualScf: true,
      acceptanceType,
      uploadedPdfUrl: pdfUrl,
      uploadedPdfName: pdfName || (acceptanceType === 'email_acceptance' ? 'Email_Acceptance.pdf' : 'Manual_Signed_SCF.pdf'),
      uploadedPdfAt: nowStr,
      uploadedPdfBy: uploaderName || 'Account Manager',
      signerName: signerName || leadData?.customerName || '',
      signerEmail: signerEmail || leadData?.customerServiceEmail || leadData?.customerEmail || '',
      notes: notes || '',
      services: resolvedServices,
      products: leadData?.products || [],
      effectiveDate: effectiveDate || acceptedDateFormatted,
      retentionStrategy: retentionStrategy || undefined,
      isRetention: Boolean(isRetention),
      updatedAt: nowStr,
    };

    if (!existingScfData) {
      scfRecordData.id = targetScfDocRef.id;
      scfRecordData.createdAt = acceptedAtIso;
      scfRecordData.createdBy = uploaderName || 'Account Manager';
      await targetScfDocRef.set(scfRecordData);
    } else {
      await targetScfDocRef.update(scfRecordData);
    }

    // Auto-cancel all other existing SCFs for this lead or company so only this manual SCF is active
    try {
      const allScfsSnap = await adminDb.collection(collectionName).doc(leadId).collection('scfs').get();
      const altCol = collectionName === 'companies' ? 'leads' : 'companies';
      const altScfsSnap = await adminDb.collection(altCol).doc(leadId).collection('scfs').get();
      const allDocs = [...allScfsSnap.docs, ...altScfsSnap.docs];
      const seenIds = new Set<string>();

      for (const d of allDocs) {
        if (d.id === targetScfDocRef.id || seenIds.has(d.id)) continue;
        seenIds.add(d.id);
        const dData = d.data();
        if (dData.status !== 'Cancelled') {
          await d.ref.update({
            status: 'Cancelled',
            cancelledAt: nowStr,
            cancelledReason: `Superseded by manual SCF upload (${targetScfDocRef.id})`,
            supersededByScfId: targetScfDocRef.id,
            updatedAt: nowStr
          }).catch(err => console.warn(`Failed to cancel other SCF ${d.id}:`, err));
        }
      }
    } catch (cancelErr) {
      console.warn(`[uploadAndAcceptManualScfAction] Error auto-cancelling other SCFs for ${leadId}:`, cancelErr);
    }

    // Update Lead / Company Document
    const currentStatus = leadData?.status || leadData?.customerStatus || '';
    const isCompanyDoc = collectionName === 'companies';
    const isAlreadySigned = ['Signed', 'Customer', 'Won', 'Signed Customer'].includes(currentStatus);
    const isLostCustomer = ['Lost', 'Lost Customer'].includes(currentStatus) || currentStatus.toLowerCase().includes('lost');

    const leadUpdates: any = {
      scfAcceptedAt: acceptedAtIso,
      scfStatus: 'Accepted',
      manualScfUploaded: true,
      manualScfUrl: pdfUrl,
      manualScfName: pdfName || (acceptanceType === 'email_acceptance' ? 'Email_Acceptance.pdf' : 'Manual_Signed_SCF.pdf'),
      manualScfAcceptedDate: acceptedAtIso,
      acceptanceType,
      tncAcceptedAt: leadData?.tncAcceptedAt || acceptedAtIso,
      termsAccepted: true,
      termsAcceptedAt: acceptedAtIso,
      emailTermsAcceptedAt: leadData?.emailTermsAcceptedAt || acceptedAtIso,
      localMileTermsAccepted: true,
      localMileTermsAcceptedAt: acceptedAtIso,
      updatedAt: nowStr
    };

    // If retention processed
    if (isRetention) {
      leadUpdates.customerStatus = 'Won';
      leadUpdates.status = 'Won';
      leadUpdates.netsuiteLeadStatus = 'CUSTOMER - Signed';
      Object.assign(leadUpdates, CLEAR_CANCELLATION_FIELDS);
      leadUpdates.bucket = 'customer_success';
    } else if (isCompanyDoc) {
      if (isLostCustomer || currentStatus === 'Quote Accepted' || currentStatus === 'Quote Sent' || !isAlreadySigned) {
        leadUpdates.status = 'Signed';
        leadUpdates.customerStatus = 'Signed';
      }
      // Clear any prior/scheduled cancellation fields when an existing company accepts a new/resell SCF
      const hasAnyCancellationState = Boolean(
        isLostCustomer ||
        leadData?.scheduledCancellation ||
        leadData?.cancellationRequested ||
        leadData?.cancellationDate ||
        leadData?.cancellationdate ||
        leadData?.cancellationProcessedAt ||
        leadData?.serviceCancelledOnDate ||
        leadData?.cancellationTheme ||
        leadData?.cancellationReason
      );
      if (hasAnyCancellationState) {
        Object.assign(leadUpdates, CLEAR_CANCELLATION_FIELDS);
      }
      // If already Signed/Customer/Won, leave active status intact
    } else if (!isAlreadySigned) {
      leadUpdates.status = 'Quote Accepted';
      leadUpdates.customerStatus = 'Quote Accepted';
    }

    // Service schedule updates
    if (services && Array.isArray(services) && services.length > 0) {
      const currentServices = leadData?.services || [];
      const currentHistory = leadData?.serviceHistory || [];

      if (currentServices.length > 0) {
        const historyRecord = {
          services: currentServices,
          products: leadData?.products || [],
          replacedAt: nowStr,
          replacedBy: `${uploaderName || 'Staff'} (Offline ${acceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Manual SCF'})`,
          scfId: targetScfDocRef.id,
          effectiveDate: effectiveDate || acceptedDateFormatted
        };
        leadUpdates.serviceHistory = [historyRecord, ...currentHistory];
      }

      const todayStr = new Date().toISOString().split('T')[0];
      const targetEffDate = effectiveDate || acceptedDateFormatted;
      if (targetEffDate > todayStr) {
        leadUpdates.scheduledServiceChange = {
          effectiveDate: targetEffDate,
          services: services,
          scfId: targetScfDocRef.id,
          createdAt: nowStr,
          source: isRetention ? 'Retention Acceptance' : 'Manual SCF'
        };
      } else {
        leadUpdates.services = services;
        leadUpdates.scheduledServiceChange = null;
      }
    }

    await leadRef.update(leadUpdates);

    // If LPO process lead, propagate 'Quote Accepted' status to all child leads
    const isLpoProcess = Boolean(
      leadData?.isParentLead ||
      leadData?.bucket === 'lpo_network' ||
      leadData?.source === 'LPO Lead Conversion' ||
      leadData?.leadSource === 'LPO Expressions of Interest'
    );

    if (isLpoProcess) {
      try {
        const childSnaps = await adminDb.collection('leads').where('parentLeadId', '==', leadId).get();
        if (!childSnaps.empty) {
          const batch = adminDb.batch();
          childSnaps.docs.forEach((cDoc) => {
            const childUpdates: any = {
              scfAcceptedAt: acceptedAtIso,
              tncAcceptedAt: acceptedAtIso,
              termsAccepted: true,
              termsAcceptedAt: acceptedAtIso,
              emailTermsAcceptedAt: acceptedAtIso,
              updatedAt: nowStr
            };
            if (isRetention) {
              childUpdates.customerStatus = 'Won';
              childUpdates.cancellationRequested = false;
            } else {
              childUpdates.status = 'Quote Accepted';
              childUpdates.customerStatus = 'Quote Accepted';
            }
            batch.update(cDoc.ref, childUpdates);
          });
          await batch.commit();
        }
      } catch (childErr) {
        console.warn('[Manual SCF] Error updating child leads:', childErr);
      }
    }

    // Call NetSuite sync if lead is synced with NetSuite
    const isSyncedWithNetSuite = (leadData?.syncedWithNetSuite === true || collectionName === 'companies' || /^\d+$/.test(String(leadId))) && Boolean(leadData?.internalid || leadData?.netsuiteId || /^\d+$/.test(String(leadId)));
    if (isSyncedWithNetSuite) {
      const commRegId = leadData?.commRegId || "";
      if (commRegId) {
        const manualUserEmail = String(uploaderEmail || signerEmail || '').trim();
        const payload1 = {
          operation: "signCustomerSCF",
          requestParams: {
            comRegId: commRegId,
            ...(manualUserEmail ? { userEmail: manualUserEmail } : {}),
          }
        };
        const nsUrl1 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc&requestData=${encodeURIComponent(JSON.stringify(payload1))}${manualUserEmail ? `&userEmail=${encodeURIComponent(manualUserEmail)}` : ''}`;
        try {
          console.log(`[Manual SCF] Calling NetSuite Script 1900 for Lead ${leadId}...`);
          const res1 = await fetch(nsUrl1, { method: "GET" });
          const text1 = await res1.text();
          if (res1.ok && (text1.includes('Commencement Register signed') || text1.includes('comRegId') || text1.includes('scriptlet.nl'))) {
            const salesRep = leadData?.accountManagerAssigned || '';
            const leadInternalId = leadData?.internalid || leadData?.netsuiteId || leadId;
            const nsUrl2 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2514&deploy=1&compid=1048144&ns-at=AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg&salesRep=${encodeURIComponent(salesRep)}&outcome=${encodeURIComponent('Sign Up')}&leadId=${encodeURIComponent(leadInternalId)}`;
            await fetch(nsUrl2, { method: "GET" }).catch(e => console.warn('[Manual SCF] NetSuite 2514 error:', e));
          }
        } catch (nsErr) {
          console.warn('[Manual SCF] NetSuite sync warning:', nsErr);
        }
      }
    }

    // Log Activity
    try {
      const typeLabel = acceptanceType === 'email_acceptance' ? 'Email Acceptance' : 'Signed Manual SCF';
      let activityNotes = '';
      if (isRetention) {
        activityNotes = `Customer Retained from Cancellation (Strategy: ${retentionStrategy || 'Customer Saved'}). Acceptance verified via ${typeLabel} (${pdfName || 'Document'}) by ${uploaderName || 'Staff'}. Confirmed by: ${signerName || 'Customer'}${signerEmail ? ` (${signerEmail})` : ''} on ${acceptedDateFormatted}.${effectiveDate ? ` Effective: ${effectiveDate}.` : ''}${notes ? ` Notes: ${notes}` : ''}`;
      } else {
        if (isCompanyDoc && (isLostCustomer || currentStatus === 'Quote Accepted' || currentStatus === 'Quote Sent')) {
          activityNotes = `Manual signed SCF uploaded (${pdfName || 'Document'}) by ${uploaderName || 'User'}. Customer successfully re-signed and reactivated (Status: Signed).`;
        } else {
          activityNotes = `Manual signed SCF uploaded (${pdfName || 'Document'}) by ${uploaderName || 'User'}. Terms & Conditions accepted on ${acceptedDateFormatted}.`;
        }
      }
      await leadRef.collection('activity').add({
        type: 'Update',
        notes: activityNotes,
        author: uploaderName || 'User',
        createdAt: nowStr
      });
    } catch (actErr) {
      console.warn('[Manual SCF] Error logging activity:', actErr);
    }

    return { 
      success: true, 
      message: isRetention 
        ? `Customer retention processed & acceptance verified on ${acceptedDateFormatted}.` 
        : `Manual SCF uploaded successfully. Terms & Conditions marked as accepted on ${acceptedDateFormatted}.`, 
      scfId: targetScfDocRef.id 
    };
  } catch (error: any) {
    console.error('Error uploading and accepting manual SCF:', error);
    return { success: false, message: error.message || 'Failed to upload and accept manual SCF.' };
  }
}

