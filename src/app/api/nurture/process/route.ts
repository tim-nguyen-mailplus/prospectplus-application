import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { sendSms, sendBulkSms } from '@/services/sms-service';
import { replaceTemplatePlaceholders, extractUserMobile } from '@/lib/template-replacer';
import { getTelephonySettingsServer } from '@/services/telephony-server';
import { getRepresentativePhoneNumber } from '@/lib/telephony';
import { getCurrentFuelSurchargeRate } from '@/lib/fuel-surcharge-history-server';
import { requireCronOrAdmin } from '@/lib/api-auth';
import { isMultiSiteBucket } from '@/lib/constants';
import { resolveMultisiteAccountManagerAdmin } from '@/lib/multisite-server';

const db = getFirestore(adminApp);

function isSendTimeReached(lastExecTimeStr: string, sendTimeConfig: string): boolean {
  if (!sendTimeConfig || sendTimeConfig === 'any') return true;
  
  const [targetHour, targetMin] = sendTimeConfig.split(':').map(Number);
  const now = new Date();
  
  // Get current date/time in Sydney timezone
  const sydneyNow = new Date(now.toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
  const sydneyTarget = new Date(sydneyNow);
  sydneyTarget.setHours(targetHour, targetMin, 0, 0);
  
  const lastExecSydney = new Date(new Date(lastExecTimeStr).toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
  
  // If the last execution (when we arrived at this step) was after today's target time,
  // then wait until tomorrow.
  if (lastExecSydney.getTime() > sydneyTarget.getTime()) {
    sydneyTarget.setDate(sydneyTarget.getDate() + 1);
  }
  
  return sydneyNow.getTime() >= sydneyTarget.getTime();
}

export async function POST(request: Request) {
  try {
    const cronAuth = await requireCronOrAdmin(request);
    if (cronAuth.errorResponse) {
      return cronAuth.errorResponse;
    }

    console.log('[Nurture Process Engine] Authorized execution run triggered.');

    const now = new Date();
    const nowStr = now.toISOString();

    // 0. Auto re-engage "Future Follow-up" leads whose followUpDate has passed
    try {
      const deferredLeadsSnap = await db.collection('leads')
        .where('customerStatus', '==', 'Future Follow-up')
        .get();
      
      const today = new Date();
      for (const deferredLeadDoc of deferredLeadsSnap.docs) {
        const data = deferredLeadDoc.data();
        if (data.followUpDate) {
          const followUpDate = new Date(data.followUpDate);
          if (!isNaN(followUpDate.getTime()) && followUpDate <= today) {
            const updates: Record<string, any> = {
              status: 'New',
              customerStatus: 'New',
              bucket: 'outbound'
            };
            await deferredLeadDoc.ref.update(updates);
            
            await deferredLeadDoc.ref.collection('activity').add({
              type: 'Update',
              date: nowStr,
              notes: `System: Re-engagement date (${followUpDate.toLocaleDateString('en-AU')}) reached. Lead status reset to New.`,
              author: 'Nurture Campaign Engine'
            });

            await deferredLeadDoc.ref.collection('tasks').add({
              title: 'Re-engage Future Follow-up Lead',
              dueDate: nowStr,
              dialerAssigned: data.dialerAssigned || null,
              isCompleted: false,
              createdAt: nowStr,
              author: 'System'
            });
            console.log(`[Nurture Process Engine] Re-engaged lead ${deferredLeadDoc.id} ('${data.companyName || 'Unknown'}').`);
          }
        }
      }
    } catch (e) {
      console.error('[Nurture Process Engine] Error re-engaging future follow-up leads:', e);
    }

    let targetLeadId: string | null = null;
    let forceExecute = false;
    let targetJourneyId: string | null = null;
    try {
      const body = await request.json();
      targetLeadId = body?.leadId || null;
      forceExecute = !!body?.forceExecute;
      targetJourneyId = body?.journeyId || null;
    } catch (e) {}

    // 1. Fetch leads with active journeys
    let docs: any[] = [];
    if (targetLeadId) {
      const leadDoc = await db.collection('leads').doc(targetLeadId).get();
      if (leadDoc.exists && (leadDoc.data()?.activeJourneys?.length || 0) > 0) {
        docs = [leadDoc];
      }
    } else {
      const leadsSnap = await db.collection('leads')
        .where('activeJourneys', '!=', [])
        .get();
      docs = leadsSnap.docs;
    }

    if (docs.length === 0) {
      return NextResponse.json({ success: true, message: 'No leads in active nurture campaigns.' });
    }

    let primarySender = 'ankith.ravindran@mailplus.com.au';
    try {
      const integrationSnap = await db.collection('outlook_integrations').doc('active_config').get();
      if (integrationSnap.exists && integrationSnap.data()?.senderEmail) {
        primarySender = integrationSnap.data()?.senderEmail;
      }
    } catch (e) {}

    let leadsProcessed = 0;
    let actionsExecuted = 0;

    for (const leadDoc of docs) {
      const leadId = leadDoc.id;
      const leadData = leadDoc.data();
      const activeJourneys: string[] = leadData.activeJourneys || [];

      for (const journeyId of activeJourneys) {
        if (targetJourneyId && journeyId !== targetJourneyId) {
          continue;
        }

        // Fetch state document
        const stateRef = leadDoc.ref.collection('journey_states').doc(journeyId);
        const stateDoc = await stateRef.get();
        let state = stateDoc.data();

        // Fetch Journey definition
        const journeySnap = await db.collection('Journeys').doc(journeyId).get();
        if (!journeySnap.exists) {
          console.warn(`[Nurture] Journey ${journeyId} not found. Skipping.`);
          continue;
        }

        const journey = journeySnap.data();
        if (!journey || journey.status !== 'active') {
          continue;
        }

        // If no state, initialize at the start node (usually the trigger node)
        if (!state) {
          const startNode = journey.nodes?.find((n: any) => n.type === 'trigger');
          if (!startNode) {
            console.error(`[Nurture] Journey ${journeyId} has no trigger node.`);
            continue;
          }

          // Find first step after trigger
          const firstEdge = journey.edges?.find((e: any) => e.source === startNode.id);
          const initialNodeId = firstEdge ? firstEdge.target : startNode.id;

          state = {
            leadId,
            journeyId,
            status: 'active',
            currentNodeId: initialNodeId,
            entryTime: nowStr,
            lastExecutionTime: nowStr,
            executionHistory: [
              {
                nodeId: startNode.id,
                nodeType: 'trigger',
                executedAt: nowStr,
                actionResult: 'Journey initialized.'
              }
            ]
          };
          await stateRef.set(state);
        }

        if (state.status !== 'active') {
          continue;
        }

        leadsProcessed++;
        let currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
        if (!currentNode) {
          console.error(`[Nurture] Current node ${state.currentNodeId} not found in Journey.`);
          continue;
        }

        // Process loop to handle immediate node traversals (like conditions)
        let traversalCount = 0;
        const maxTraversals = 5; // Prevent infinite loops
        let stateUpdated = false;

        while (currentNode && traversalCount < maxTraversals) {
          traversalCount++;

          if (currentNode.type === 'wait') {
            const config = currentNode.config || {};
            const duration = parseFloat(config.duration || '0');
            const unit = config.unit || 'days'; // 'hours' or 'days'

            const lastExec = new Date(state.lastExecutionTime).getTime();
            const delayMs = unit === 'hours' ? duration * 3600000 : duration * 86400000;

            if (now.getTime() - lastExec >= delayMs || forceExecute) {
              // Time elapsed! Find next node
              const nextEdge = journey.edges?.find((e: any) => e.source === currentNode.id);
              if (nextEdge) {
                state.currentNodeId = nextEdge.target;
                state.lastExecutionTime = nowStr;
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'wait',
                  executedAt: nowStr,
                  actionResult: `Wait of ${duration} ${unit} completed.${forceExecute ? ' (Manually Bypassed)' : ''}`
                });
                stateUpdated = true;
                currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
                continue; // Evaluate next node immediately
              } else {
                // End of journey path
                state.status = 'completed';
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'wait',
                  executedAt: nowStr,
                  actionResult: 'End of path reached after wait.'
                });
                stateUpdated = true;
                break;
              }
            } else {
              // Still waiting
              break;
            }
          }

          if (currentNode.type === 'condition') {
            const config = currentNode.config || {};
            const conditionField = config.field || 'bucket';
            const conditionValue = config.value;

            // Evaluate condition
            const leadVal = leadData[conditionField];
            const isMatch = String(leadVal).toLowerCase().trim() === String(conditionValue).toLowerCase().trim();

            // Find matching edge
            const matchingEdge = journey.edges?.find((e: any) => {
              if (e.source !== currentNode!.id) return false;
              // If condition matches, look for edge labeled 'true' or 'match'. Otherwise 'false' or 'no-match'
              const cond = e.condition || 'true';
              return isMatch ? (cond === 'true' || cond === 'match') : (cond === 'false' || cond === 'no-match');
            });

            if (matchingEdge) {
              state.currentNodeId = matchingEdge.target;
              state.executionHistory.push({
                nodeId: currentNode.id,
                nodeType: 'condition',
                executedAt: nowStr,
                actionResult: `Condition evaluated: ${conditionField} == ${conditionValue} (${isMatch ? 'Match' : 'No Match'})`
              });
              stateUpdated = true;
              currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
              continue; // Move immediately to next node
            } else {
              // Fallback default edge
              const defaultEdge = journey.edges?.find((e: any) => e.source === currentNode!.id);
              if (defaultEdge) {
                state.currentNodeId = defaultEdge.target;
                stateUpdated = true;
                currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
                continue;
              }
              break;
            }
          }

          const nodeConfig = currentNode.config || {};

          if (currentNode.type === 'email_open_condition' || (currentNode.type === 'condition' && nodeConfig.conditionType === 'email_opened')) {
            const config = nodeConfig;
            const timeoutHours = Number(config.timeoutHours) || 72; // default 3 days wait
            
            // Fetch deliveries for this lead and journey
            const deliveriesSnap = await db.collection('campaign_deliveries')
              .where('campaignId', '==', journeyId)
              .where('leadId', '==', leadId)
              .get();

            let isOpened = false;
            let firstSentTime: Date | null = null;

            deliveriesSnap.forEach(dDoc => {
              const dData = dDoc.data();
              if (dData.openedAt && Array.isArray(dData.openedAt) && dData.openedAt.length > 0) {
                isOpened = true;
              }
              if (dData.sentAt) {
                const t = new Date(dData.sentAt);
                if (!firstSentTime || t < (firstSentTime as Date)) firstSentTime = t;
              }
            });

            const elapsedHours = firstSentTime ? (now.getTime() - (firstSentTime as Date).getTime()) / (1000 * 60 * 60) : 0;

            if (isOpened) {
              const matchingEdge = journey.edges?.find((e: any) => 
                e.source === currentNode!.id && 
                (e.condition === 'opened' || e.condition === 'true' || e.condition === 'match')
              );
              if (matchingEdge) {
                state.currentNodeId = matchingEdge.target;
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'email_open_condition',
                  executedAt: nowStr,
                  actionResult: 'Recipient email open confirmed! Routed to Opened path.'
                });
                stateUpdated = true;
                currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
                continue;
              }
            } else if (elapsedHours >= timeoutHours || forceExecute) {
              const matchingEdge = journey.edges?.find((e: any) => 
                e.source === currentNode!.id && 
                (e.condition === 'unopened' || e.condition === 'false' || e.condition === 'no-match')
              );
              if (matchingEdge) {
                state.currentNodeId = matchingEdge.target;
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'email_open_condition',
                  executedAt: nowStr,
                  actionResult: `Email open timeout reached (${timeoutHours}h). Routed to Unopened path.`
                });
                stateUpdated = true;
                currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
                continue;
              }
            } else {
              // Still waiting for recipient to open or for timeout
              break;
            }
          }

          if (currentNode.type === 'action') {
            const config = currentNode.config || {};

            // Weekdays-only constraint (Sydney Timezone)
            if (config.weekdaysOnly && !forceExecute) {
              const sydneyNow = new Date(new Date().toLocaleString('en-US', { timeZone: 'Australia/Sydney' }));
              const day = sydneyNow.getDay(); // 0 = Sunday, 6 = Saturday
              if (day === 0 || day === 6) {
                // Skip execution for now, evaluate on next run
                break;
              }
            }

            const sendTime = config.sendTime;

            if (sendTime && sendTime !== 'any') {
              if (!isSendTimeReached(state.lastExecutionTime, sendTime) && !forceExecute) {
                // Not the right time to send yet. Keep on this node and break.
                break;
              }
            }

            const actionType = config.actionType; // 'email' | 'sms'

            // 1. Personalize general variables
            const rootContactName = leadData.contactName || leadData.mainContact || '';
            let contactName = rootContactName || 'Valued Customer';
            let contactFirstName = rootContactName ? rootContactName.trim().split(' ')[0] : 'Valued Customer';
            let localMilePlusAuthLink = '';
            let localMileSecurityCode = leadData.securityCode || leadData.localMileSecurityCode || '';
            let contactPhone = leadData.customerPhone || leadData.mobile || leadData.phone || '';
            let recipientEmail = leadData.customerEmail || leadData.customerServiceEmail || leadData.email || '';
            const allContactPhones: string[] = [];
            if (leadData.mobile) allContactPhones.push(leadData.mobile);
            if (leadData.customerPhone) allContactPhones.push(leadData.customerPhone);
            if (leadData.phone) allContactPhones.push(leadData.phone);
            
            try {
              const contactsSnap = await leadDoc.ref.collection('contacts').get();
              if (!contactsSnap.empty) {
                // Collect phone numbers from all contacts in subcollection
                contactsSnap.docs.forEach((cDoc: any) => {
                  const cData = cDoc.data() || {};
                  const cPhone = cData.mobile || cData.phone;
                  if (cPhone) allContactPhones.push(cPhone);
                });

                // Prioritize primary contact with an email, or first contact with an email, or first contact doc
                const primaryContactDoc = contactsSnap.docs.find((doc: any) => doc.data()?.isPrimary && doc.data()?.email?.trim());
                const contactWithEmailDoc = contactsSnap.docs.find((doc: any) => doc.data()?.email?.trim());
                const targetContactDoc = primaryContactDoc || contactWithEmailDoc || contactsSnap.docs[0];
                const contactData = targetContactDoc.data() || {};

                if (contactData.name) {
                  contactName = contactData.name;
                  contactFirstName = contactData.name.split(' ')[0];
                }
                if (contactData.localMilePlusAuthLink) {
                  localMilePlusAuthLink = contactData.localMilePlusAuthLink;
                }
                if (contactData.securityCode) {
                  localMileSecurityCode = contactData.securityCode;
                }
                if (contactData.phone || contactData.mobile) {
                  contactPhone = contactData.phone || contactData.mobile;
                }
                if (contactData.email && contactData.email.trim()) {
                  recipientEmail = contactData.email.trim();
                }
              }
            } catch (e) {
              console.error('Error fetching contact for nurture action:', e);
            }

            // 2. Resolve Account Manager Details from Firestore users collection
            const rawAmName = leadData.accountManagerAssigned || leadData.salesRepAssigned || leadData.customerSuccessAssigned || '';
            let amName = rawAmName;
            let amMobile = leadData.accountManagerMobile || '';
            let amCalendly = leadData.salesRepAssignedCalendlyLink || '';
            let amEmail = '';
            let amPhone = '';

            if (rawAmName) {
              try {
                const amNameTrimmed = rawAmName.trim();
                const userDocById = await db.collection('users').doc(amNameTrimmed).get();
                let matchedUser: any = userDocById.exists ? userDocById.data() : null;

                if (!matchedUser) {
                  const usersSnap = await db.collection('users').get();
                  const targetLower = amNameTrimmed.toLowerCase();
                  const foundDoc = usersSnap.docs.find(doc => {
                    const uData = doc.data() || {};
                    const fullName = `${uData.firstName || ''} ${uData.lastName || ''}`.trim().toLowerCase();
                    const displayName = (uData.displayName || '').trim().toLowerCase();
                    const name = (uData.name || '').trim().toLowerCase();
                    const email = (uData.email || '').trim().toLowerCase();
                    return fullName === targetLower || displayName === targetLower || name === targetLower || email === targetLower || doc.id.toLowerCase() === targetLower;
                  });
                  if (foundDoc) {
                    matchedUser = foundDoc.data();
                  }
                }

                if (matchedUser) {
                  const activeProvider = (await getTelephonySettingsServer()).activeProvider;
                  amName = `${matchedUser.firstName || ''} ${matchedUser.lastName || ''}`.trim() || matchedUser.displayName || matchedUser.name || amNameTrimmed;
                  amMobile = getRepresentativePhoneNumber(matchedUser, activeProvider) || matchedUser.mobileNumber || matchedUser.mobile || matchedUser.phoneNumber || matchedUser.phone || amMobile;
                  amCalendly = matchedUser.calendlyLink || amCalendly;
                  amEmail = matchedUser.email || amEmail;
                  amPhone = getRepresentativePhoneNumber(matchedUser, activeProvider) || matchedUser.phoneNumber || matchedUser.phone || amMobile;
                }
              } catch (amErr) {
                console.error('Error resolving AM details for nurture action:', amErr);
              }
            }

            // 3. Calculate Trials Remaining accurately
            let trialsRemaining = 5;
            if (leadData.localMileTrialsRemaining !== undefined && leadData.localMileTrialsRemaining !== null) {
              trialsRemaining = Number(leadData.localMileTrialsRemaining);
            } else if (leadData.jobCount !== undefined && leadData.jobCount !== null) {
              trialsRemaining = Math.max(0, 5 - Number(leadData.jobCount));
            } else {
              try {
                const jobsSnap = await leadDoc.ref.collection('localMileJobs').get();
                if (!jobsSnap.empty) {
                  const validJobsCount = jobsSnap.docs.filter((d: any) => {
                    const st = d.data()?.status;
                    return st !== 'recredited' && st !== 'cancelled';
                  }).length;
                  trialsRemaining = Math.max(0, 5 - validJobsCount);
                }
              } catch (err) {
                console.error('Error calculating trials remaining for nurture action:', err);
              }
            }

            // 4. Resolve Franchisee Details
            let franchiseeName = leadData.franchisee || 'MailPlus';
            let franchiseeMainContact = '';
            let franchiseeEmail = '';
            let franchiseeMobile = '';
            try {
              let franchiseeData: any = null;
              if (leadData.franchisee_id) {
                const fIdStr = String(leadData.franchisee_id);
                const franDoc = await db.collection('franchisees').doc(fIdStr).get();
                if (franDoc.exists) {
                  franchiseeData = franDoc.data();
                } else {
                  const franSnap1 = await db.collection('franchisees').where('internalId', '==', fIdStr).limit(1).get();
                  if (!franSnap1.empty) {
                    franchiseeData = franSnap1.docs[0].data();
                  } else {
                    const franSnap2 = await db.collection('franchisees').where('internalId', '==', Number(leadData.franchisee_id)).limit(1).get();
                    if (!franSnap2.empty) {
                      franchiseeData = franSnap2.docs[0].data();
                    }
                  }
                }
              }
              if (!franchiseeData && leadData.franchisee) {
                const franSnap = await db.collection('franchisees').where('name', '==', leadData.franchisee).limit(1).get();
                if (!franSnap.empty) {
                  franchiseeData = franSnap.docs[0].data();
                }
              }
              if (franchiseeData) {
                franchiseeName = franchiseeData.name || franchiseeData.mainContact || leadData.franchisee || 'MailPlus';
                franchiseeMainContact = franchiseeData.mainContact || franchiseeData.name || '';
                franchiseeEmail = franchiseeData.email || '';
                franchiseeMobile = franchiseeData.mobile || franchiseeData.phone || '';
              }
            } catch (franErr) {
              console.error('Error resolving Franchisee details for nurture action:', franErr);
            }

            const scfLink = leadData.dynamicScfUrl || (leadId ? `https://prospectplus.com.au/scf/${leadId}` : '');
            const sofLink = leadData.sofLink || leadData.standingOrderFormLink || '';
            const localMileLink = leadData.localMileRegistrationLink || '';

            const placeholderCtx = {
              lead: { ...leadData, id: leadId },
              contact: { name: contactName, firstName: contactFirstName, email: recipientEmail, phone: contactPhone, localMilePlusAuthLink, securityCode: localMileSecurityCode },
              accountManager: {
                name: amName,
                mobile: amMobile,
                telcodeNumber: amMobile,
                email: amEmail,
                calendly: amCalendly
              },
              fuelSurchargeRate: await getCurrentFuelSurchargeRate(),
              salesRep: amName,
              franchisee: {
                name: franchiseeName,
                mainContact: franchiseeMainContact,
                email: franchiseeEmail,
                mobile: franchiseeMobile
              },
              customLinks: {
                bookingUrlId: leadData.bookingUrlId || '',
                generalBookingUrlId: leadData.generalBookingUrlId || '',
                scfLink,
                sofLink,
                localMileLink,
                localMileActivationLink: localMilePlusAuthLink,
                localMileSecurityCode,
                trialsRemaining
              }
            };

            if (actionType === 'email') {
              const templateId = config.templateId;
              if (!templateId) {
                console.error(`[Nurture] Action node ${currentNode.id} has no templateId defined.`);
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'action',
                  executedAt: nowStr,
                  actionResult: `Action skipped: No email template configured for this step.`
                });
                stateUpdated = true;
                break;
              }

              const templateDoc = await db.collection('marketing_templates').doc(templateId).get();

              if (!templateDoc.exists) {
                console.error(`[Nurture] Template ${templateId} not found.`);
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'action',
                  executedAt: nowStr,
                  actionResult: `Action skipped: Email template '${templateId}' not found.`
                });
                stateUpdated = true;
                break;
              }

              const templateData = templateDoc.data();
              let bodyHtml = templateData?.body || '';
              let subject = templateData?.subject || 'Outbound Drip';

              subject = replaceTemplatePlaceholders(subject, placeholderCtx);
              bodyHtml = replaceTemplatePlaceholders(bodyHtml, placeholderCtx);

              // 2. Personalize and inject any Action Buttons
              // We search for action buttons defined in the journey to resolve them
              const actionNodes = journey.nodes?.filter((n: any) => n.type === 'action_button') || [];
              let baseUrl = 'https://prospectplus.com.au';
              try {
                const urlObj = new URL(request.url || '', baseUrl);
                baseUrl = `${urlObj.protocol}//${urlObj.host}`;
                if (baseUrl.includes('0.0.0.0') || baseUrl.includes('127.0.0.1')) {
                  baseUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
                }
              } catch(e) {}

              for (const actNode of actionNodes) {
                const actConfig = actNode.config || {};
                const buttonTag = `{{Journey.${actNode.id}}}`;
                const triggerUrl = `${baseUrl}/api/nurture/action-trigger?leadId=${leadId}&journeyId=${journeyId}&nodeId=${actNode.id}&redirect=${encodeURIComponent(actConfig.redirectUrl || baseUrl)}`;
                
                bodyHtml = bodyHtml.replace(new RegExp(buttonTag.replace(/[-\/\\^$*+?.()|[\]{}]/g, '\\$&'), 'gi'), triggerUrl);
              }

              // Route SMTP dynamically or use custom static email
              let sender = primarySender;
              const fromEmailMode = config.fromEmailMode || 'dynamic';
              if (fromEmailMode === 'static') {
                sender = config.customFromEmail || primarySender;
              } else {
                const fallbackSender = config.fallbackFromEmail || primarySender;
                const manager = (amName || leadData.accountManagerAssigned || leadData.salesRepAssigned || '').trim().toLowerCase();
                sender = fallbackSender;
                if (manager === 'lee russell') {
                  sender = 'lee.russell@mailplus.com.au';
                } else if (manager === 'kerina helliwell') {
                  sender = 'kerina.helliwell@mailplus.com.au';
                } else if (manager === 'luke forbes') {
                  sender = 'luke.forbes@mailplus.com.au';
                } else if (amEmail) {
                  sender = amEmail;
                } else if (manager) {
                  sender = `${manager.replace(/\s+/g, '.')}@mailplus.com.au`;
                }
              }

              if (!recipientEmail) {
                console.warn(`[Nurture] Lead ${leadId} has no recipient email. Skipping email step.`);
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'action',
                  executedAt: nowStr,
                  actionResult: `Action skipped: Lead has no valid recipient email address.`
                });
                stateUpdated = true;
                break;
              }

              bodyHtml = bodyHtml.replace(/\{\{sender\.email\}\}/gi, sender);

              const sendResult = await sendPhysicalEmail({
                to: recipientEmail,
                subject,
                html: bodyHtml,
                customFrom: sender,
                leadId,
                notifyOnOpen: !!config.notifyOnOpen,
                notifyUserEmail: config.notifyUserEmail,
                trackingCategory: 'nurture',
                campaignId: journeyId,
                campaignName: journey.name || 'Nurture Campaign'
              });

              if (!sendResult.success) {
                console.error(`[Nurture] Email dispatch failed for lead ${leadId}:`, sendResult.error);
                await leadDoc.ref.collection('activity').add({
                  type: 'Email',
                  date: nowStr,
                  notes: `Nurture email failed to send: '${subject}'. Error: ${sendResult.error || 'Unknown error'}`,
                  author: 'Nurture Campaign Engine'
                });
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'action',
                  executedAt: nowStr,
                  actionResult: `Action 'email' failed: ${sendResult.error || 'Transmission failure.'}`
                });
                stateUpdated = true;
                break;
              }

              // Log Activity on the Lead
              await leadDoc.ref.collection('activity').add({
                type: 'Email',
                date: nowStr,
                notes: `Nurture email dispatched: '${subject}'. Status: ${sendResult.simulated ? 'Simulated' : 'Delivered'}.`,
                author: 'Nurture Campaign Engine'
              });

              actionsExecuted++;
            } else if (actionType === 'sms') {
              let smsMessage = config.smsMessage || '';
              
              if (config.smsTemplateId && config.smsTemplateId !== 'custom') {
                try {
                  const smsTemplateDoc = await db.collection('marketing_sms_templates').doc(config.smsTemplateId).get();
                  if (smsTemplateDoc.exists) {
                    const templateData = smsTemplateDoc.data();
                    if (templateData?.body) {
                      smsMessage = templateData.body;
                    }
                  }
                } catch (err) {
                  console.error(`[Nurture] Failed to fetch SMS template ${config.smsTemplateId}`, err);
                }
              }
              
              smsMessage = replaceTemplatePlaceholders(smsMessage, placeholderCtx);

              // Determine target phones for SMS
              // If multiple numbers exist across lead / contacts, dispatch to all distinct valid numbers
              const targetPhones = Array.from(new Set(
                [contactPhone, ...allContactPhones]
                  .map(p => (p || '').trim())
                  .filter(Boolean)
              ));

              if (targetPhones.length === 0) {
                console.warn(`[Nurture] Lead ${leadId} has no phone number. Skipping SMS step.`);
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'action',
                  executedAt: nowStr,
                  actionResult: `Action skipped: Lead has no valid phone number.`
                });
                stateUpdated = true;
                break;
              }

              // Dispatch via sendBulkSms if multiple phones, or sendSms if single
              const sendResult = targetPhones.length > 1
                ? await sendBulkSms(targetPhones, smsMessage)
                : await sendSms(targetPhones[0], smsMessage);

              // Log delivery record in campaign_deliveries for each recipient phone
              for (const phoneItem of targetPhones) {
                try {
                  const deliveryRef = db.collection('campaign_deliveries').doc();
                  await deliveryRef.set({
                    id: deliveryRef.id,
                    campaignId: journeyId,
                    campaignName: journey.name || 'Nurture Campaign',
                    leadId,
                    leadPhone: phoneItem,
                    companyName: leadData.companyName || leadData.company_name || 'Unknown',
                    leadName: contactName || null,
                    sentAt: nowStr,
                    status: sendResult.success ? 'delivered' : 'failed',
                    errorMessage: sendResult.success ? null : (sendResult.message || 'SMS send failed'),
                    type: 'sms',
                    trackingCategory: 'nurture',
                    isNurture: true,
                    message: smsMessage
                  });
                } catch (delErr) {
                  console.error('[Nurture] Error recording SMS delivery record:', delErr);
                }
              }

              if (!sendResult.success) {
                console.error(`[Nurture] SMS dispatch failed for lead ${leadId}:`, sendResult.message);
                await leadDoc.ref.collection('activity').add({
                  type: 'SMS',
                  date: nowStr,
                  notes: `Nurture SMS failed to send to ${targetPhones.join(', ')}: '${smsMessage.substring(0, 50)}...'. Error: ${sendResult.message}`,
                  author: 'Nurture Campaign Engine'
                });
                state.executionHistory.push({
                  nodeId: currentNode.id,
                  nodeType: 'action',
                  executedAt: nowStr,
                  actionResult: `Action 'sms' failed: ${sendResult.message}`
                });
                stateUpdated = true;
                break;
              }

              // Log Activity on the Lead
              await leadDoc.ref.collection('activity').add({
                type: 'SMS',
                date: nowStr,
                notes: `Nurture SMS dispatched to ${targetPhones.join(', ')}: '${smsMessage.substring(0, 80)}...'. Status: Delivered.`,
                author: 'Nurture Campaign Engine'
              });

              actionsExecuted++;
            }

            // Move to next step
            const nextEdge = journey.edges?.find((e: any) => e.source === currentNode!.id);
            if (nextEdge) {
              state.currentNodeId = nextEdge.target;
              state.lastExecutionTime = nowStr;
              state.executionHistory.push({
                nodeId: currentNode.id,
                nodeType: 'action',
                executedAt: nowStr,
                actionResult: `Action '${actionType}' completed.`
              });
              stateUpdated = true;
              currentNode = journey.nodes?.find((n: any) => n.id === state.currentNodeId);
              break;
            } else {
              state.status = 'completed';
              state.executionHistory.push({
                nodeId: currentNode.id,
                nodeType: 'action',
                executedAt: nowStr,
                actionResult: `Action '${actionType}' completed. End of journey.`
              });
              stateUpdated = true;
              break;
            }
          }

          if (currentNode.type === 'end_action') {
            const config = currentNode.config || {};
            const { newStatus, newBucket, reassignUser, reassignRole } = config;

            const updates: Record<string, any> = {};
            let logs = `Nurture Campaign completed.`;

            if (newStatus) {
              updates.status = newStatus;
              logs += ` Status updated to '${newStatus}'.`;
            }
            if (newBucket) {
              updates.bucket = newBucket;
              logs += ` Bucket updated to '${newBucket}'.`;
            }
            if (reassignUser) {
              if (reassignRole === 'Sales Rep') {
                updates.salesRepAssigned = reassignUser;
              } else if (reassignRole === 'Account Manager') {
                updates.accountManagerAssigned = reassignUser;
              } else if (reassignRole === 'Dialer') {
                updates.dialerAssigned = reassignUser;
              } else {
                updates.accountManagerAssigned = reassignUser;
              }
              logs += ` Reassigned to ${reassignRole} '${reassignUser}'.`;
            }
            if (newBucket && isMultiSiteBucket(newBucket)) {
              const multisiteAm = await resolveMultisiteAccountManagerAdmin(db);
              updates.accountManagerAssigned = multisiteAm.displayName;
              updates.salesRepAssigned = multisiteAm.displayName;
              updates.accountManagerUid = multisiteAm.uid;
              updates.assignedTo = multisiteAm.uid;
              logs += ` Automatically assigned to '${multisiteAm.displayName}'.`;
            }

            if (Object.keys(updates).length > 0) {
              await leadDoc.ref.update(updates);
            }

            if (config.deactivateLocalMilePlus) {
              try {
                const contactsSnap = await leadDoc.ref.collection('contacts').where('accessToLocalMile', '==', 'yes').limit(1).get();
                if (!contactsSnap.empty) {
                  const localMileContact = contactsSnap.docs[0].data();
                  if (localMileContact.email) {
                    const response = await fetch("https://us-central1-localmile-plus.cloudfunctions.net/deactivateExternalUserAccount", {
                      method: "POST",
                      headers: {
                        "Content-Type": "application/json",
                        "x-api-key": process.env.LOCALMILE_PLUS_API_KEY || process.env.EXTERNAL_API_KEY || ""
                      },
                      body: JSON.stringify({
                        email: localMileContact.email,
                        customer_id: leadId
                      })
                    });
                    if (!response.ok) {
                      console.error("[Nurture] Failed to deactivate LocalMile user account", await response.text());
                      logs += ` Failed to deactivate LocalMile Plus account.`;
                    } else {
                      logs += ` Deactivated LocalMile Plus account for ${localMileContact.email}.`;
                    }
                  }
                }
              } catch (apiError) {
                console.error("[Nurture] Error calling deactivateExternalUserAccount", apiError);
                logs += ` Error deactivating LocalMile Plus account.`;
              }
            }

            // Log completion activity
            await leadDoc.ref.collection('activity').add({
              type: 'Update',
              date: nowStr,
              notes: logs,
              author: 'Nurture Campaign Engine'
            });

            state.status = 'completed';
            state.executionHistory.push({
              nodeId: currentNode.id,
              nodeType: 'end_action',
              executedAt: nowStr,
              actionResult: `Campaign rules executed: ${logs}`
            });

            stateUpdated = true;
            break;
          }

          // If node doesn't match any known types, exit
          break;
        }

        // If journey complete, clean up lead's activeJourneys array
        if (state.status === 'completed' || state.status === 'stopped') {
          await leadDoc.ref.update({
            activeJourneys: FieldValue.arrayRemove(journeyId)
          });
        }

        if (stateUpdated) {
          await stateRef.set(state, { merge: true });
        }
      }
    }

    return NextResponse.json({
      success: true,
      message: `Nurture run completed. Processed ${leadsProcessed} lead journey evaluations. Executed ${actionsExecuted} actions.`
    });

  } catch (error: any) {
    console.error('[Nurture Process Engine] Failure:', error);
    return NextResponse.json({ success: false, message: error.message }, { status: 500 });
  }
}
