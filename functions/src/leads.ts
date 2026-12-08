import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';
import * as crypto from 'crypto';
import fetch from 'node-fetch';
import { sendAutomatedEmail } from './services/emailDispatcher';

export const onLeadUpdated = functions
  .region('australia-southeast1')
  .firestore.document('leads/{leadId}')
  .onUpdate(async (change, context) => {
    const beforeData = change.before.data();
    const afterData = change.after.data();

    const db = admin.firestore();

    try {
      // Normalize Website source campaign if it was defaulted to Outbound
      const rawUpdatedSource = afterData.customerSource || afterData.source || afterData.leadSource || '';
      if (typeof rawUpdatedSource === 'string' && rawUpdatedSource.trim().toLowerCase().includes('website')) {
        const campUpdates: any = {};
        if (!afterData.campaign || String(afterData.campaign).trim().toLowerCase() === 'outbound') {
          campUpdates.campaign = 'Inbound';
        }
        if (!afterData.customerCampaign || String(afterData.customerCampaign).trim().toLowerCase() === 'outbound') {
          campUpdates.customerCampaign = 'Inbound';
        }
        if (Object.keys(campUpdates).length > 0) {
          await change.after.ref.update(campUpdates);
          Object.assign(afterData, campUpdates);
        }
      }

      // Generate generalBookingUrlId if missing and AM/Sales Rep is assigned
      if (!afterData.generalBookingUrlId) {
        const amName = afterData.accountManagerAssigned || afterData.salesRepAssigned;
        if (amName) {
          const updates: any = {
            generalBookingUrlId: crypto.randomUUID()
          };
          if (!afterData.accountManagerAssigned && afterData.salesRepAssigned) {
            updates.accountManagerAssigned = afterData.salesRepAssigned;
            updates.bucket = 'account_manager';
          }
          await change.after.ref.update(updates);
          Object.assign(afterData, updates);
        }
      }

      // If a lead is marked as 'Lost', stop all active nurture journeys
      if ((afterData.status === 'Lost' || afterData.status === 'Lost Customer') && beforeData.status !== afterData.status) {
        const currentActive: string[] = afterData.activeJourneys || [];
        if (currentActive.length > 0) {
          for (const oldJourneyId of currentActive) {
            try {
              await db.collection('leads')
                .doc(context.params.leadId)
                .collection('journey_states')
                .doc(oldJourneyId)
                .update({
                  status: 'stopped',
                  lastExecutionTime: new Date().toISOString()
                });
            } catch (e) {
              // Document might not exist
            }
          }
          
          await change.after.ref.update({
            activeJourneys: [],
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          });
          
          await db.collection('leads').doc(context.params.leadId).collection('activity').add({
            type: 'Update',
            date: new Date().toISOString(),
            notes: `All active nurture journeys were stopped because the lead was marked as ${afterData.status}.`,
            author: 'System Automation'
          });
          
          functions.logger.info(`Stopped all nurture journeys for lead ${context.params.leadId} as it was marked as ${afterData.status}`);
        }
        
        return null; // Stop further processing for enrollment
      }

      // Fetch all active nurture journeys
      const journeysSnapshot = await db.collection('Journeys').where('status', '==', 'active').get();
      
      let newJourneyId: string | null = null;
      let newJourneyName: string | null = null;
      let cancelOtherJourneys = false;
      let matchedGroupDetails: any = null;

      const parseLeadDate = (val: any): Date | null => {
        if (!val) return null;
        if (typeof val?.toDate === 'function') return val.toDate();
        if (typeof val === 'number') return new Date(val);
        if (typeof val === 'string') {
          const parsed = new Date(val);
          if (!isNaN(parsed.getTime())) return parsed;
        }
        return null;
      };

      const getFieldValue = (field: string, leadData: any) => {
        if (field === 'cancellationCategory') {
          return (leadData.cancellationCategory || leadData.cancellationWhy || '').toString().trim();
        }
        if (field === 'isCompany' || field === 'recordType') {
          const isComp = leadData.isCompany === true || String(leadData.isCompany).toLowerCase() === 'true' || leadData.recordType === 'company';
          return isComp ? 'Company' : 'Lead';
        }
        if (field === 'localMileJobCount') {
          return Number(leadData.jobCount || 0);
        }
        if (field === 'localMileTermsAccepted') {
          return leadData.localMileTermsAccepted === true || String(leadData.localMileTermsAccepted).toLowerCase() === 'true';
        }
        return (leadData[field] ?? '').toString().trim();
      };

      const evaluateCondition = (cond: any, leadData: any) => {
        if (!cond.field) return false;
        const op = cond.operator || 'equals';

        if (cond.field === 'dateLeadEntered' || cond.field === 'dateEntered' || cond.field === 'createdAt') {
          const leadDate = parseLeadDate(leadData.dateLeadEntered || leadData.dateEntered || leadData.createdAt || leadData.createdDate);
          if (op === 'is_empty') return !leadDate;
          if (op === 'is_not_empty') return !!leadDate;
          if (!leadDate) return false;

          const leadTime = leadDate.getTime();
          let fromStr = cond.valueFrom || '';
          let toStr = cond.valueTo || '';

          if (cond.value && typeof cond.value === 'string' && cond.value.includes('|')) {
            const parts = cond.value.split('|');
            fromStr = fromStr || parts[0];
            toStr = toStr || parts[1];
          } else if (!fromStr && cond.value) {
            fromStr = String(cond.value);
          }

          if (op === 'between') {
            let match = true;
            if (fromStr) {
              const fromTime = new Date(`${fromStr}T00:00:00`).getTime();
              if (!isNaN(fromTime)) match = match && leadTime >= fromTime;
            }
            if (toStr) {
              const toTime = new Date(`${toStr}T23:59:59.999`).getTime();
              if (!isNaN(toTime)) match = match && leadTime <= toTime;
            }
            return match;
          }

          if (op === 'after' || op === 'greater_than') {
            if (!fromStr) return true;
            const fromTime = new Date(`${fromStr}T00:00:00`).getTime();
            return !isNaN(fromTime) ? leadTime >= fromTime : true;
          }

          if (op === 'before' || op === 'less_than') {
            const targetStr = toStr || fromStr;
            if (!targetStr) return true;
            const toTime = new Date(`${targetStr}T23:59:59.999`).getTime();
            return !isNaN(toTime) ? leadTime <= toTime : true;
          }

          if (op === 'equals') {
            if (!fromStr) return true;
            const fromTime = new Date(`${fromStr}T00:00:00`).getTime();
            const toTime = new Date(`${fromStr}T23:59:59.999`).getTime();
            return leadTime >= fromTime && leadTime <= toTime;
          }

          if (op === 'not_equals') {
            if (!fromStr) return true;
            const fromTime = new Date(`${fromStr}T00:00:00`).getTime();
            const toTime = new Date(`${fromStr}T23:59:59.999`).getTime();
            return leadTime < fromTime || leadTime > toTime;
          }
        }

        if (op === 'is_empty') {
          const val = getFieldValue(cond.field, leadData);
          if (typeof val === 'boolean') return !val;
          if (typeof val === 'number') return false;
          return val === '' || val === null || val === undefined;
        }

        if (op === 'is_not_empty') {
          const val = getFieldValue(cond.field, leadData);
          if (typeof val === 'boolean') return val;
          if (typeof val === 'number') return true;
          return val !== '' && val !== null && val !== undefined;
        }

        if (cond.field === 'localMileJobCount') {
          const leadNum = Number(leadData.jobCount || 0);
          const targetNum = Number(cond.value);
          return op === 'not_equals' ? leadNum !== targetNum : leadNum === targetNum;
        }

        if (cond.field === 'localMileTermsAccepted') {
          const isAccepted = leadData.localMileTermsAccepted === true || String(leadData.localMileTermsAccepted).toLowerCase() === 'true';
          const targetValue = cond.value === true || String(cond.value).toLowerCase() === 'true';
          return op === 'not_equals' ? isAccepted !== targetValue : isAccepted === targetValue;
        }

        const leadVal = getFieldValue(cond.field, leadData).toLowerCase();
        const targetVal = String(cond.value || '').toLowerCase().trim();

        if (op === 'not_equals') {
          return leadVal !== targetVal;
        }
        return leadVal === targetVal;
      };

      for (const journeyDoc of journeysSnapshot.docs) {
        if (newJourneyId) break; // Only trigger one new journey enrollment per update

        const journeyData = journeyDoc.data();
        const triggerNode = journeyData.nodes?.find((n: any) => n.type === 'trigger');
        
        if (triggerNode?.config?.autoEnroll) {
          let groups = triggerNode.config.enrollConditionGroups;
          
          // Fallback for older single condition format
          if (!groups && triggerNode.config.enrollField && triggerNode.config.enrollValue) {
            groups = [{
              conditions: [{
                field: triggerNode.config.enrollField,
                value: triggerNode.config.enrollValue
              }]
            }];
          }

          if (groups && groups.length > 0) {
            for (let i = 0; i < groups.length; i++) {
              const group = groups[i];
              if (!group.conditions || group.conditions.length === 0) continue;

              let allConditionsMetNow = true;
              let wasMetBefore = true;
              let hasChangedCondition = false;
              
              for (const cond of group.conditions) {
                const metNow = evaluateCondition(cond, afterData);
                const metBefore = evaluateCondition(cond, beforeData);
                
                if (!metNow) {
                  allConditionsMetNow = false;
                }
                if (!metBefore) {
                  wasMetBefore = false;
                }
                
                // Did the field value change in this update?
                if (getFieldValue(cond.field, beforeData) !== getFieldValue(cond.field, afterData)) {
                  hasChangedCondition = true;
                }
              }
              
              // Only enroll if conditions are met now, and they either weren't met before,
              // OR one of the condition fields just changed (triggering the enrollment rule).
              if (allConditionsMetNow && (!wasMetBefore || hasChangedCondition)) {
                newJourneyId = journeyDoc.id;
                newJourneyName = journeyData.name || 'Unnamed Journey';
                cancelOtherJourneys = !!triggerNode.config.cancelOtherJourneys;
                matchedGroupDetails = group;
                break; // Found a matching group
              }
            }
          }
        }
      }
      
      if (newJourneyId) {
        const currentActive: string[] = afterData.activeJourneys || [];
        
        // Prevent re-enrolling if already actively enrolled in this exact journey
        if (!currentActive.includes(newJourneyId)) {
          let journeysToKeep = [...currentActive];
          
          if (cancelOtherJourneys) {
            journeysToKeep = [newJourneyId];
            
            // Mark previously active journey states as stopped
            for (const oldJourneyId of currentActive) {
              if (oldJourneyId !== newJourneyId) {
                try {
                  await db.collection('leads')
                    .doc(context.params.leadId)
                    .collection('journey_states')
                    .doc(oldJourneyId)
                    .update({
                      status: 'stopped',
                      lastExecutionTime: new Date().toISOString()
                    });
                } catch (e) {
                  // Document might not exist if it was just pending
                }
              }
            }
          } else {
            journeysToKeep.push(newJourneyId);
          }
          
          await change.after.ref.update({
            activeJourneys: journeysToKeep,
            updatedAt: admin.firestore.FieldValue.serverTimestamp()
          });

          // Log activity
          const conditionNotes = matchedGroupDetails.conditions.map((c: any) => `${c.field} = ${c.value}`).join(' AND ');

          await db.collection('leads').doc(context.params.leadId).collection('activity').add({
            type: 'Update',
            date: new Date().toISOString(),
            notes: `Lead automatically enrolled in journey: ${newJourneyName} due to matching conditions: [${conditionNotes}].${cancelOtherJourneys ? ' Other active journeys were cancelled.' : ''}`,
            author: 'System Automation'
          });

          functions.logger.info(`Lead ${context.params.leadId} enrolled in Nurture Journey: ${newJourneyName}`);
        }
      }
    } catch (error) {
      functions.logger.error(`Error processing dynamic auto-enrollment for lead ${context.params.leadId}:`, error);
    }
    
    return null;
  });

function generateRandomAlphanumeric(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let result = '';
  for (let i = 0; i < length; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return result;
}

async function getUniqueProspectPlusId(db: admin.firestore.Firestore): Promise<string> {
  let unique = false;
  let candidate = '';
  let attempts = 0;
  while (!unique && attempts < 20) {
    attempts++;
    candidate = `MP${generateRandomAlphanumeric(6)}`;
    const leadsSnap = await db.collection('leads').where('prospectPlusId', '==', candidate).limit(1).get();
    if (!leadsSnap.empty) continue;
    const companiesSnap = await db.collection('companies').where('prospectPlusId', '==', candidate).limit(1).get();
    if (!companiesSnap.empty) continue;
    unique = true;
  }
  return candidate;
}

export const onLeadCreated = functions
  .region('australia-southeast1')
  .firestore.document('leads/{leadId}')
  .onCreate(async (snap, context) => {
    const data = snap.data();
    const db = admin.firestore();
    const updates: any = {};
    
    if (!data.prospectPlusId) {
      const uniqueId = await getUniqueProspectPlusId(db);
      updates.prospectPlusId = uniqueId;
      functions.logger.info(`Assigned Prospect+ ID ${uniqueId} to lead ${context.params.leadId}`);
    }

    const rawCreatedSource = data.customerSource || data.source || data.leadSource || '';
    if (typeof rawCreatedSource === 'string' && rawCreatedSource.trim().toLowerCase().includes('website')) {
      if (!data.campaign || String(data.campaign).trim().toLowerCase() === 'outbound') {
        updates.campaign = 'Inbound';
      }
      if (!data.customerCampaign || String(data.customerCampaign).trim().toLowerCase() === 'outbound') {
        updates.customerCampaign = 'Inbound';
      }
    }

    const isLpoLead = data.bucket === 'lpo_network' || data.bucket === 'LPO Network' || data.isLpoLead || data.lpoLeadId || data.linkedLpoLeadId || /(\bLPO\b|Post Office)/i.test(data.companyName || '');
    if (isLpoLead) {
      updates.accountManagerAssigned = "Kerry O'Neill";
      updates.salesRepAssigned = "Kerry O'Neill";
      if (data.bucket !== 'lpo_network') {
        updates.bucket = 'lpo_network';
      }
      functions.logger.info(`Assigned LPO AM/SalesRep Kerry O'Neill and bucket lpo_network to lead ${context.params.leadId}`);
    } else {
      let am = data.accountManagerAssigned;
      if (!am) {
        try {
          const poolNames = ['Lee Russell', 'Kerina Helliwell'];
          const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
          const usersSnap = await db.collection('users').get();
          const poolUsers = usersSnap.docs
            .map(d => ({ id: d.id, ...d.data() } as any))
            .filter(u => {
              const name = u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim();
              return poolNames.includes(name);
            });

          const availableUsers = poolUsers.filter(u => {
            const lp = u.leaveProfile;
            if (!lp || !lp.isOnLeave) return true;
            // If leave ended, user is available
            if (lp.endDate && todayStr > lp.endDate) return true;
            // If stopAssignment is enabled and currently in leave period, not available
            if (lp.stopAssignment) {
              if (lp.startDate && todayStr < lp.startDate) return true;
              return false;
            }
            return true;
          });

          if (availableUsers.length > 0) {
            const chosen = availableUsers[Math.floor(Math.random() * availableUsers.length)];
            am = chosen.displayName || `${chosen.firstName || ''} ${chosen.lastName || ''}`.trim();
          } else {
            // If all pool users are on leave, check if any backup is configured
            const backups = poolUsers.map(u => u.leaveProfile?.backupAmName).filter(Boolean);
            if (backups.length > 0) {
              am = backups[0];
            } else {
              am = Math.random() < 0.5 ? 'Lee Russell' : 'Kerina Helliwell';
            }
          }
        } catch (err) {
          functions.logger.error("Error evaluating AM leave in onLeadCreated:", err);
          am = Math.random() < 0.5 ? 'Lee Russell' : 'Kerina Helliwell';
        }
        updates.accountManagerAssigned = am;
        updates.salesRepAssigned = am;
        functions.logger.info(`Assigned AM/SalesRep ${am} to new lead ${context.params.leadId}`);
      }
    }

    if (!data.generalBookingUrlId) {
      updates.generalBookingUrlId = crypto.randomUUID();
      functions.logger.info(`Generated generalBookingUrlId for new lead ${context.params.leadId}`);
    }

    if (!data.localMileRegistrationLink) {
      const token = encryptLeadId(context.params.leadId);
      updates.localMileRegistrationLink = `https://prospectplus.com.au/localmile-registration/${token}`;
      functions.logger.info(`Generated localMileRegistrationLink for new lead ${context.params.leadId}`);
    }

    if (!data.sofLink && checkHasAmpo(data) && checkHasPostalAddress(data)) {
      const token = encryptLeadId(context.params.leadId);
      updates.sofLink = `https://prospectplus.com.au/sof/${token}`;
      functions.logger.info(`Generated sofLink for new lead ${context.params.leadId}`);
    }

    if (Object.keys(updates).length > 0) {
      await snap.ref.update(updates);
    }

    // If document ID is numeric, sync to MailPlus API v2
    const leadId = context.params.leadId;
    if (/^\d+$/.test(leadId)) {
      try {
        const fullData = { ...data, ...updates };
        const payloadObject: Record<string, any> = {
          "Document ID": Number(leadId)
        };

        for (const [key, val] of Object.entries(fullData)) {
          if (val && typeof (val as any).toDate === 'function') {
            payloadObject[key] = (val as any).toDate().toISOString();
          } else {
            payloadObject[key] = val;
          }
        }

        const apiKey = process.env.GENERAL_API_KEY || process.env.RTA_GENERAL_API_KEY || process.env.MAILPLUS_GENERAL_API_KEY || '708aa067-d67d-73e6-8967-66786247f5d7';
        const response = await fetch('https://app.mailplus.com.au/api/v2/leads', {
          method: 'POST',
          headers: {
            'GENERAL_API_KEY': apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify([payloadObject])
        });

        functions.logger.info(`Synced new numeric lead ${leadId} to MailPlus API v2. Status: ${response.status}`);
      } catch (apiErr) {
        functions.logger.error(`Failed to sync new numeric lead ${leadId} to MailPlus API v2:`, apiErr);
      }
    }

    return null;
  });

export const onCompanyCreated = functions
  .region('australia-southeast1')
  .firestore.document('companies/{companyId}')
  .onCreate(async (snap, context) => {
    const data = snap.data();
    const db = admin.firestore();
    const updates: any = {};
    
    if (!data.localMileRegistrationLink) {
      const token = encryptLeadId(context.params.companyId);
      updates.localMileRegistrationLink = `https://prospectplus.com.au/localmile-registration/${token}`;
    }

    const rawCompanySource = data.customerSource || data.source || data.leadSource || '';
    if (typeof rawCompanySource === 'string' && rawCompanySource.trim().toLowerCase().includes('website')) {
      if (!data.campaign || String(data.campaign).trim().toLowerCase() === 'outbound') {
        updates.campaign = 'Inbound';
      }
      if (!data.customerCampaign || String(data.customerCampaign).trim().toLowerCase() === 'outbound') {
        updates.customerCampaign = 'Inbound';
      }
    }

    if (!data.sofLink && checkHasAmpo(data) && checkHasPostalAddress(data)) {
      const token = encryptLeadId(context.params.companyId);
      updates.sofLink = `https://prospectplus.com.au/sof/${token}`;
      functions.logger.info(`Generated sofLink for company ${context.params.companyId}`);
    }

    if (!data.prospectPlusId) {
      // Check if there is an existing lead with the same document ID that already has a Prospect+ ID
      const leadDoc = await db.collection('leads').doc(context.params.companyId).get();
      let uniqueId = '';
      if (leadDoc.exists && leadDoc.data()?.prospectPlusId) {
        uniqueId = leadDoc.data()?.prospectPlusId;
      } else {
        uniqueId = await getUniqueProspectPlusId(db);
      }
      updates.prospectPlusId = uniqueId;
      functions.logger.info(`Assigned Prospect+ ID ${uniqueId} to company ${context.params.companyId}`);
    }
    
    if (Object.keys(updates).length > 0) {
      await snap.ref.update(updates);
    }

    // Sync newly created company document to MailPlus / RTA API v2
    const companyId = context.params.companyId;
    try {
      const serializeFirestoreValue = (val: unknown): unknown => {
        if (val === null || val === undefined) return val;
        if (val instanceof Date) return val.toISOString();
        if (typeof val === 'object') {
          const obj = val as Record<string, unknown>;
          if (typeof obj.toDate === 'function') {
            const converted = (obj as { toDate: () => Date }).toDate();
            return converted instanceof Date ? converted.toISOString() : converted;
          }
          if (
            typeof obj._seconds === 'number' &&
            (typeof obj._nanoseconds === 'number' || obj._nanoseconds === undefined) &&
            Object.keys(obj).every((k) => k === '_seconds' || k === '_nanoseconds')
          ) {
            const ms = obj._seconds * 1000 + Math.floor((obj._nanoseconds ?? 0) / 1_000_000);
            return new Date(ms).toISOString();
          }
          if (Array.isArray(val)) {
            return val.map((item) => serializeFirestoreValue(item));
          }
          const result: Record<string, unknown> = {};
          for (const [k, nested] of Object.entries(obj)) {
            if (nested !== undefined) {
              result[k] = serializeFirestoreValue(nested);
            }
          }
          return result;
        }
        return val;
      };

      const fullData = { ...data, ...updates };
      const parsedDocId = /^\d+$/.test(companyId) && Number.isSafeInteger(Number(companyId))
        ? Number(companyId)
        : companyId;

      const payloadObject: Record<string, unknown> = {
        'Document ID': parsedDocId,
      };

      for (const [key, val] of Object.entries(fullData)) {
        if (key === 'Document ID' || val === undefined) continue;
        payloadObject[key] = serializeFirestoreValue(val);
      }

      const apiKey =
        process.env.GENERAL_API_KEY ||
        process.env.RTA_GENERAL_API_KEY ||
        process.env.MAILPLUS_GENERAL_API_KEY ||
        '708aa067-d67d-73e6-8967-66786247f5d7';

      const response = await fetch('https://app.mailplus.com.au/api/v2/companies', {
        method: 'POST',
        headers: {
          'GENERAL-API-KEY': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify([payloadObject]),
      });

      const responseText = await response.text().catch(() => '');
      if (!response.ok) {
        functions.logger.error(
          `Failed to sync new company ${companyId} to MailPlus API v2 (HTTP ${response.status}): ${responseText.slice(0, 500)}`
        );
      } else {
        functions.logger.info(
          `Synced new company ${companyId} to MailPlus API v2. Status: ${response.status}`,
          responseText ? responseText.slice(0, 300) : ''
        );
      }
    } catch (apiErr) {
      functions.logger.error(`Failed to sync new company ${companyId} to MailPlus API v2:`, apiErr);
    }

    return null;
  });

export const assignProspectPlusIdsFallback = functions
  .region('australia-southeast1')
  .pubsub.schedule('every 15 minutes')
  .onRun(async (context) => {
    const db = admin.firestore();
    
    // Check leads
    try {
      const leadsSnap1 = await db.collection('leads').orderBy('createdAt', 'desc').limit(100).get();
      const leadsSnap2 = await db.collection('leads').orderBy('dateCreated', 'desc').limit(100).get();
      
      const seenLeads = new Set<string>();
      const combinedDocs = [];
      
      for (const doc of [...leadsSnap1.docs, ...leadsSnap2.docs]) {
        if (!seenLeads.has(doc.id)) {
          seenLeads.add(doc.id);
          combinedDocs.push(doc);
        }
      }

      for (const doc of combinedDocs) {
        const data = doc.data();
        if (!data.prospectPlusId) {
          const uniqueId = await getUniqueProspectPlusId(db);
          await doc.ref.update({ prospectPlusId: uniqueId });
          functions.logger.info(`Fallback: Assigned Prospect+ ID ${uniqueId} to lead ${doc.id}`);
        }
      }
    } catch (e) {
      functions.logger.error('Fallback sync failed for leads:', e);
    }
    
    // Check companies
    try {
      const companiesSnap = await db.collection('companies').orderBy('createdAt', 'desc').limit(100).get();
      for (const doc of companiesSnap.docs) {
        const data = doc.data();
        if (!data.prospectPlusId) {
          const leadDoc = await db.collection('leads').doc(doc.id).get();
          let uniqueId = '';
          if (leadDoc.exists && leadDoc.data()?.prospectPlusId) {
            uniqueId = leadDoc.data()?.prospectPlusId;
          } else {
            uniqueId = await getUniqueProspectPlusId(db);
          }
          await doc.ref.update({ prospectPlusId: uniqueId });
          functions.logger.info(`Fallback: Assigned Prospect+ ID ${uniqueId} to company ${doc.id}`);
        }
      }
    } catch (e) {
      functions.logger.error('Fallback sync failed for companies:', e);
    }
    return null;
  });

/**
 * Core logic to generate daily website leads report, build email, and dispatch it.
 */
export async function runWebsiteLeadsReport(dateString: string, recipients: string[], fromAddress?: string): Promise<any> {
  const db = admin.firestore();
  functions.logger.info(`Generating website leads report for date: ${dateString}`);

  // Parse target date (yesterday)
  // dateString is DD-MM-YYYY
  const [day, month, year] = dateString.split("-").map(Number);
  
  const dayStr = String(day).padStart(2, '0');
  const monthStr = String(month).padStart(2, '0');
  const dateCreatedString = `${dayStr}/${monthStr}/${year}`;

  const threeDaysAgo = new Date();
  threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

  // 1. Query by dateCreated (DD/MM/YYYY exact match)
  const q1 = await db.collection("leads").where("dateCreated", "==", dateCreatedString).get();

  // 2. Query by createdAt (ISO string range)
  const q2 = await db.collection("leads").where("createdAt", ">=", threeDaysAgo.toISOString()).get();

  // 3. Query by createdAt (Timestamp range)
  const q3 = await db.collection("leads").where("createdAt", ">=", admin.firestore.Timestamp.fromDate(threeDaysAgo)).get();

  // Combine and deduplicate
  const allLeadsMap = new Map();
  q1.docs.forEach(doc => allLeadsMap.set(doc.id, doc.data()));
  q2.docs.forEach(doc => allLeadsMap.set(doc.id, doc.data()));
  q3.docs.forEach(doc => allLeadsMap.set(doc.id, doc.data()));
  const allLeads = Array.from(allLeadsMap.values());

  // Filter yesterday's website leads
  const targetStart = new Date(year, month - 1, day, 0, 0, 0, 0);
  const targetEnd = new Date(year, month - 1, day, 23, 59, 59, 999);

  const filteredLeads = allLeads.filter(lead => {
    // 1. Check Source (Website)
    const source = (lead.source || lead.leadSource || lead.customerSource || "").toLowerCase();
    if (!source.includes("website")) return false;

    // 2. Check Date Match
    // Case A: dateCreated matches DD/MM/YYYY exactly
    if (lead.dateCreated === dateCreatedString) return true;

    // Case B: createdAt falls within the target Date range
    if (lead.createdAt) {
      let createdDate: Date;
      if (typeof lead.createdAt.toDate === "function") {
        createdDate = lead.createdAt.toDate();
      } else {
        createdDate = new Date(lead.createdAt);
      }
      if (createdDate >= targetStart && createdDate <= targetEnd) {
        return true;
      }
    }

    // Case C: dateLeadEntered matches target date range or is in DD/MM/YYYY
    if (lead.dateLeadEntered) {
      if (lead.dateLeadEntered.includes("/")) {
        const [d, m, y] = lead.dateLeadEntered.split("/");
        if (d && m && y) {
          const enteredDate = new Date(Number(y), Number(m) - 1, Number(d));
          if (enteredDate.getDate() === day && (enteredDate.getMonth() + 1) === month && enteredDate.getFullYear() === year) {
            return true;
          }
        }
      } else {
        const enteredDate = new Date(lead.dateLeadEntered);
        if (!isNaN(enteredDate.getTime()) && enteredDate >= targetStart && enteredDate <= targetEnd) {
          return true;
        }
      }
    }

    return false;
  });

  // Aggregate counts by accountManagerAssigned and franchisee
  const amCounts: Record<string, number> = {};
  const franchiseeCounts: Record<string, number> = {};

  filteredLeads.forEach(l => {
    const am = l.accountManagerAssigned || "Unassigned AM";
    amCounts[am] = (amCounts[am] || 0) + 1;

    const fran = l.franchisee || "Unassigned Franchisee";
    franchiseeCounts[fran] = (franchiseeCounts[fran] || 0) + 1;
  });

  const amReport = Object.entries(amCounts)
    .map(([am, count]) => ({ am, count }))
    .sort((a, b) => b.count - a.count);

  const franReport = Object.entries(franchiseeCounts)
    .map(([fran, count]) => ({ fran, count }))
    .sort((a, b) => b.count - a.count);

  // Construct Email HTML template adhering to outbound email templates rules
  const leadRowsHtml = filteredLeads.length > 0
    ? filteredLeads.map(l => {
        const addressParts = [
          (l.street || "").trim(),
          (l.city || "").trim(),
          (l.state || "").trim(),
          (l.zip || "").trim()
        ].filter(Boolean);
        const address = addressParts.join(", ") || "N/A";

        return `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${l.companyName || 'Unknown Company'}</strong></td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${address}</td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${l.franchisee || 'Unassigned'}</td>
        </tr>`;
      }).join("")
    : `<tr><td colspan="3" style="padding: 20px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No website leads were created yesterday.</td></tr>`;

  const amRowsHtml = amReport.length > 0
    ? amReport.map(r => `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${r.am}</strong></td>
          <td align="right" style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${r.count}</td>
        </tr>`).join("")
    : `<tr><td colspan="2" style="padding: 10px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No AM data.</td></tr>`;

  const franRowsHtml = franReport.length > 0
    ? franReport.map(r => `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${r.fran}</strong></td>
          <td align="right" style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${r.count}</td>
        </tr>`).join("")
    : `<tr><td colspan="2" style="padding: 10px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No Franchisee data.</td></tr>`;

  const emailHtml = `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <title>Daily Website Leads Report</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; -webkit-text-size-adjust: 100%;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; border-collapse: separate;">
          <!-- Banner Logo -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <!-- Body Content -->
          <tr>
            <td style="padding: 30px 25px; background-color: #ffffff;">
              <h2 style="margin: 0 0 10px; font-size: 20px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">Daily Website Leads Report</h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; line-height: 1.5; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Here is the daily summary of leads created with source <strong>Website</strong> yesterday (<strong>${dateString}</strong>).
              </p>
              
              <div style="margin-bottom: 25px; padding: 15px; background-color: #f8fafc; border-left: 4px solid #095c7b; border-radius: 4px;">
                <p style="margin: 0; font-size: 13px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Total Website Leads Created: <strong style="color: #095c7b; font-size: 15px;">${filteredLeads.length}</strong>
                </p>
              </div>

              <!-- List of leads -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Leads List</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Company</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Address</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Franchisee</th>
                  </tr>
                </thead>
                <tbody>
                  ${leadRowsHtml}
                </tbody>
              </table>

              <!-- AM Breakdown -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Leads by Assigned Account Manager</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Account Manager</th>
                    <th align="right" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold; width: 80px;">Count</th>
                  </tr>
                </thead>
                <tbody>
                  ${amRowsHtml}
                </tbody>
              </table>

              <!-- Franchisee Breakdown -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Leads by Assigned Franchisee</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Franchisee</th>
                    <th align="right" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold; width: 80px;">Count</th>
                  </tr>
                </thead>
                <tbody>
                  ${franRowsHtml}
                </tbody>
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const toStr = recipients.join(", ");
  const result = await sendAutomatedEmail({
    to: toStr,
    subject: `Daily Website Leads Report - ${dateString}`,
    html: emailHtml,
    customFrom: fromAddress || 'ankith.ravindran@mailplus.com.au'
  });

  return {
    success: result.success,
    simulated: result.simulated,
    totalLeads: filteredLeads.length,
    emailHtml
  };
}

/**
 * Scheduled Cloud Function that runs daily at 6:15 AM Sydney time.
 */
export const sendDailyWebsiteLeadsReport = functions
  .region("australia-southeast1")
  .pubsub.schedule("0 * * * *")
  .timeZone("Australia/Sydney")
  .onRun(async (context) => {
    functions.logger.info("Executing scheduled sendDailyWebsiteLeadsReport function...");

    const db = admin.firestore();
    let recipients = ["ankith.ravindran@mailplus.com.au", "alexandra.bathman@mailplus.com.au"];
    let frequency = "06:00"; // Default to 6 AM Sydney Time
    let fromAddress = "ankith.ravindran@mailplus.com.au";

    try {
      const configDoc = await db.collection("settings").doc("daily_website_leads_report").get();
      if (configDoc.exists) {
        const data = configDoc.data();
        if (data) {
          if (Array.isArray(data.recipients) && data.recipients.length > 0) {
            recipients = data.recipients;
          }
          if (data.frequency) {
            frequency = data.frequency;
          }
          if (data.fromAddress) {
            fromAddress = data.fromAddress;
          }
        }
      }
    } catch (err) {
      functions.logger.error("Failed to load recipients list", err);
    }

    if (frequency === "disabled") {
      functions.logger.info("Daily website leads report is disabled. Skipping execution.");
      return;
    }

    // Check current hour in Sydney
    const sydneyHourStr = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      hour: "numeric",
      hour12: false
    }).format(new Date());

    const currentHour = parseInt(sydneyHourStr, 10);
    const targetHour = parseInt(frequency.split(":")[0], 10);

    if (currentHour !== targetHour) {
      functions.logger.info(`Current Sydney hour is ${currentHour}, target hour is ${targetHour}. Skipping execution.`);
      return;
    }

    const sydneyFormatter = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    const now = new Date();
    now.setDate(now.getDate() - 1); // Yesterday

    const parts = sydneyFormatter.formatToParts(now);
    const day = parts.find(p => p.type === 'day')?.value;
    const month = parts.find(p => p.type === 'month')?.value;
    const year = parts.find(p => p.type === 'year')?.value;

    const dateString = `${day}-${month}-${year}`;

    try {
      await runWebsiteLeadsReport(dateString, recipients, fromAddress);
    } catch (err) {
      functions.logger.error("Error executing daily website leads report:", err);
    }
  });

function formatBucketName(bucketStr: string): string {
  if (!bucketStr) return 'Unassigned / Default';
  const b = String(bucketStr).toLowerCase().trim();
  if (b === 'account_manager' || b === 'account manager') return 'Account Manager';
  if (b === 'outbound') return 'Outbound';
  if (b === 'field_sales' || b === 'field sales') return 'Field Sales';
  if (b === 'inbound') return 'Inbound';
  if (b === 'customer_success' || b === 'customer success') return 'Customer Success';
  if (b === 'nurture') return 'Nurture';
  if (b === 'marketing') return 'Marketing';
  if (b === 'lpo_plus') return 'LPO Plus';
  if (b === 'lpo_network') return 'LPO Network';
  if (b === 'in_review') return 'In Review';
  if (b === 'multisite') return 'MultiSite';
  return b.split('_').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
}

export async function runFranchiseeLeadsReport(dateString: string, recipients: string[], fromAddress?: string) {
  const db = admin.firestore();

  // Load Franchisee Users map/sets to identify franchisee accounts
  const usersSnap = await db.collection("users").get();
  const franchiseeUserIds = new Set<string>();
  const franchiseeUserEmails = new Set<string>();
  const franchiseeUserNames = new Set<string>();

  usersSnap.docs.forEach(doc => {
    const u = doc.data();
    const role = (u.activeRole || u.role || '').toLowerCase().trim();
    const assignedRoles = (u.assignedRoles || []).map((r: any) => String(r).toLowerCase().trim());
    const isFranchisee = role === 'franchisee' || assignedRoles.includes('franchisee');

    if (isFranchisee) {
      franchiseeUserIds.add(doc.id);
      if (u.email) franchiseeUserEmails.add(String(u.email).toLowerCase().trim());
      const dName = u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim();
      if (dName) franchiseeUserNames.add(String(dName).toLowerCase().trim());
    }
  });

  const [d, m, y] = dateString.split("-").map(Number);
  const targetStart = new Date(y, m - 1, d, 0, 0, 0, 0);
  const targetEnd = new Date(y, m - 1, d, 23, 59, 59, 999);

  const dayStr = String(d).padStart(2, '0');
  const monthStr = String(m).padStart(2, '0');
  const dateCreatedString = `${dayStr}/${monthStr}/${y}`;

  const threeDaysAgo = new Date();
  threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

  const q1 = await db.collection("leads").where("dateCreated", "==", dateCreatedString).get();
  const q2 = await db.collection("leads").where("createdAt", ">=", threeDaysAgo.toISOString()).get();
  const q3 = await db.collection("leads").where("createdAt", ">=", admin.firestore.Timestamp.fromDate(threeDaysAgo)).get();
  const q4 = await db.collection("leads").where("isZeeCreated", "==", true).get();

  const allLeadsMap = new Map();
  q1.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  q2.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  q3.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  q4.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  const allLeads = Array.from(allLeadsMap.values());

  const filteredLeads = allLeads.filter(lead => {
    let isDateMatch = false;
    if (lead.dateCreated === dateCreatedString) {
      isDateMatch = true;
    } else if (lead.createdAt) {
      let createdDate: Date;
      if (typeof lead.createdAt.toDate === "function") {
        createdDate = lead.createdAt.toDate();
      } else {
        createdDate = new Date(lead.createdAt);
      }
      if (createdDate >= targetStart && createdDate <= targetEnd) {
        isDateMatch = true;
      }
    } else if (lead.dateLeadEntered) {
      if (lead.dateLeadEntered.includes("/")) {
        const [ld, lm, ly] = lead.dateLeadEntered.split("/");
        if (ld && lm && ly) {
          const enteredDate = new Date(Number(ly), Number(lm) - 1, Number(ld));
          if (enteredDate.getDate() === d && (enteredDate.getMonth() + 1) === m && enteredDate.getFullYear() === y) {
            isDateMatch = true;
          }
        }
      } else {
        const enteredDate = new Date(lead.dateLeadEntered);
        if (!isNaN(enteredDate.getTime()) && enteredDate >= targetStart && enteredDate <= targetEnd) {
          isDateMatch = true;
        }
      }
    }

    if (!isDateMatch) return false;

    if (lead.isZeeCreated === true) return true;

    const createdByRole = String(lead.createdByRole || lead.creatorRole || '').toLowerCase().trim();
    if (createdByRole === 'franchisee') return true;

    const sourceVal = String(lead.source || lead.leadSource || lead.customerSource || '').toLowerCase();
    if (sourceVal.includes('franchisee') || lead.leadSource === '-4') return true;

    const uid = String(lead.createdByUid || '').trim();
    if (uid && franchiseeUserIds.has(uid)) return true;

    const email = String(lead.createdByEmail || lead.creatorEmail || '').toLowerCase().trim();
    if (email && franchiseeUserEmails.has(email)) return true;

    const creatorName = String(lead.createdBy || lead.createdByName || lead.author || lead.creator || '').toLowerCase().trim();
    if (creatorName && (franchiseeUserNames.has(creatorName) || franchiseeUserEmails.has(creatorName))) return true;

    return false;
  });

  const franchiseeCounts: Record<string, number> = {};
  const bucketCounts: Record<string, number> = {};
  const amCounts: Record<string, number> = {};

  filteredLeads.forEach(l => {
    const fran = l.franchisee || l.franchiseeName || "Unassigned Franchisee";
    franchiseeCounts[fran] = (franchiseeCounts[fran] || 0) + 1;

    const rawBucket = l.bucket || (l.fieldSales ? 'field_sales' : 'outbound');
    const formattedBucket = formatBucketName(rawBucket);
    bucketCounts[formattedBucket] = (bucketCounts[formattedBucket] || 0) + 1;

    const isAmBucket = rawBucket === 'account_manager' || rawBucket === 'account manager' || formattedBucket === 'Account Manager';
    if (isAmBucket) {
      const am = l.accountManagerAssigned || l.salesRepAssigned || "Unassigned AM";
      amCounts[am] = (amCounts[am] || 0) + 1;
    }
  });

  const franReport = Object.entries(franchiseeCounts)
    .map(([fran, count]) => ({ fran, count }))
    .sort((a, b) => b.count - a.count);

  const bucketReport = Object.entries(bucketCounts)
    .map(([bucket, count]) => ({ bucket, count }))
    .sort((a, b) => b.count - a.count);

  const amReport = Object.entries(amCounts)
    .map(([am, count]) => ({ am, count }))
    .sort((a, b) => b.count - a.count);

  const leadRowsHtml = filteredLeads.length > 0
    ? filteredLeads.map(l => {
        const addressParts = [
          (l.street || (l.address && l.address.street) || "").trim(),
          (l.city || (l.address && l.address.city) || "").trim(),
          (l.state || (l.address && l.address.state) || "").trim(),
          (l.zip || (l.address && l.address.zip) || "").trim()
        ].filter(Boolean);
        const address = addressParts.join(", ") || "N/A";
        const creator = l.createdBy || l.createdByName || l.createdByEmail || l.author || l.creator || "Franchisee User";
        const formattedBucket = formatBucketName(l.bucket || (l.fieldSales ? 'field_sales' : 'outbound'));
        const assignedAm = l.accountManagerAssigned || l.salesRepAssigned || "-";

        return `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 10px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${l.companyName || 'Unknown Company'}</strong></td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${address}</td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${l.franchisee || l.franchiseeName || 'Unassigned'}</td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${formattedBucket}</td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${assignedAm}</td>
          <td style="padding: 10px 12px; font-size: 13px; color: #4a5568; font-family: 'Inter', system-ui, -apple-system, sans-serif;">${creator}</td>
        </tr>`;
      }).join("")
    : `<tr><td colspan="6" style="padding: 20px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No franchisee generated leads were created yesterday.</td></tr>`;

  const franRowsHtml = franReport.length > 0
    ? franReport.map(r => `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${r.fran}</strong></td>
          <td align="right" style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${r.count}</td>
        </tr>`).join("")
    : `<tr><td colspan="2" style="padding: 10px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No Franchisee breakdown data.</td></tr>`;

  const bucketRowsHtml = bucketReport.length > 0
    ? bucketReport.map(r => `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${r.bucket}</strong></td>
          <td align="right" style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${r.count}</td>
        </tr>`).join("")
    : `<tr><td colspan="2" style="padding: 10px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No bucket breakdown data.</td></tr>`;

  const amRowsHtml = amReport.length > 0
    ? amReport.map(r => `
        <tr style="border-bottom: 1px solid #edf2f7;">
          <td style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif;"><strong>${r.am}</strong></td>
          <td align="right" style="padding: 8px 12px; font-size: 13px; color: #2d3748; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: bold;">${r.count}</td>
        </tr>`).join("")
    : `<tr><td colspan="2" style="padding: 10px; text-align: center; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif;">No leads assigned to Account Managers.</td></tr>`;

  const emailHtml = `
<!DOCTYPE html PUBLIC "-//W3C//DTD XHTML 1.0 Transitional//EN" "http://www.w3.org/TR/xhtml1/DTD/xhtml1-transitional.dtd">
<html xmlns="http://www.w3.org/1999/xhtml">
<head>
  <meta http-equiv="Content-Type" content="text/html; charset=utf-8" />
  <title>Daily Franchisee Generated Leads Report</title>
</head>
<body style="margin: 0; padding: 0; background-color: #f4f7f8; -webkit-text-size-adjust: 100%;">
  <table width="100%" border="0" cellpadding="0" cellspacing="0" style="background-color: #f4f7f8; padding: 20px 0; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
    <tr>
      <td align="center">
        <table align="center" width="600" border="0" cellpadding="0" cellspacing="0" style="max-width: 600px; margin: 0 auto; background-color: #ffffff; border-radius: 12px; border: 1px solid #e2e8f0; overflow: hidden; border-collapse: separate;">
          <!-- Banner Logo -->
          <tr>
            <td align="center" style="background-color: #095c7b; padding: 25px 20px; text-align: center;">
              <img src="https://lh3.googleusercontent.com/d/1hhLMkl8NmyhkhDT9jDg9AYIhbIRsjQQD" alt="MailPlus Logo" width="135" style="display: inline-block; vertical-align: middle; border: 0; outline: none; text-decoration: none; max-height: 42px; width: auto;" />
            </td>
          </tr>
          <!-- Body Content -->
          <tr>
            <td style="padding: 30px 25px; background-color: #ffffff;">
              <h2 style="margin: 0 0 10px; font-size: 20px; color: #095c7b; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 700;">Daily Franchisee Generated Leads Report</h2>
              <p style="margin: 0 0 20px; font-size: 14px; color: #4a5568; line-height: 1.5; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                Daily summary of leads created yesterday (<strong>${dateString}</strong>) by users with the Franchisee role.
              </p>
              
              <div style="margin-bottom: 25px; padding: 15px; background-color: #f8fafc; border-left: 4px solid #095c7b; border-radius: 4px;">
                <p style="margin: 0; font-size: 13px; color: #475569; font-family: 'Inter', system-ui, -apple-system, sans-serif;">
                  Total Franchisee Generated Leads: <strong style="color: #095c7b; font-size: 15px;">${filteredLeads.length}</strong>
                </p>
              </div>

              <!-- Franchisee Breakdown -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Breakdown by Individual Franchisee</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Franchisee</th>
                    <th align="right" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold; width: 80px;">Leads Count</th>
                  </tr>
                </thead>
                <tbody>
                  ${franRowsHtml}
                </tbody>
              </table>

              <!-- Bucket Breakdown -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Breakdown by Lead Bucket</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Bucket</th>
                    <th align="right" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold; width: 80px;">Leads Count</th>
                  </tr>
                </thead>
                <tbody>
                  ${bucketRowsHtml}
                </tbody>
              </table>

              <!-- Account Manager Breakdown for Account Manager Bucket -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Account Manager Assignments (Account Manager Bucket)</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse; margin-bottom: 25px;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Account Manager</th>
                    <th align="right" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold; width: 80px;">Leads Count</th>
                  </tr>
                </thead>
                <tbody>
                  ${amRowsHtml}
                </tbody>
              </table>

              <!-- List of leads -->
              <h3 style="margin: 25px 0 10px; font-size: 16px; color: #1a202c; border-bottom: 2px solid #edf2f7; padding-bottom: 6px; font-family: 'Inter', system-ui, -apple-system, sans-serif; font-weight: 600;">Franchisee Leads Details</h3>
              <table width="100%" border="0" cellpadding="0" cellspacing="0" style="border-collapse: collapse;">
                <thead>
                  <tr style="background-color: #f7fafc; border-bottom: 2px solid #edf2f7;">
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Company</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Address</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Franchisee</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Bucket</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">AM</th>
                    <th align="left" style="padding: 8px 12px; font-size: 11px; color: #718096; font-family: 'Inter', system-ui, -apple-system, sans-serif; text-transform: uppercase; font-weight: bold;">Created By</th>
                  </tr>
                </thead>
                <tbody>
                  ${leadRowsHtml}
                </tbody>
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
                <a href="{{unsubscribe_link}}" style="color: #095c7b; text-decoration: underline;">Unsubscribe here</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const toStr = recipients.join(", ");
  const result = await sendAutomatedEmail({
    to: toStr,
    subject: `Daily Franchisee Generated Leads Report - ${dateString}`,
    html: emailHtml,
    customFrom: fromAddress || 'ankith.ravindran@mailplus.com.au'
  });

  return {
    success: result.success,
    simulated: result.simulated,
    totalLeads: filteredLeads.length,
    emailHtml
  };
}

/**
 * Scheduled Cloud Function that runs hourly and sends daily franchisee generated leads report.
 */
export const sendDailyFranchiseeLeadsReport = functions
  .region("australia-southeast1")
  .pubsub.schedule("0 * * * *")
  .timeZone("Australia/Sydney")
  .onRun(async (context) => {
    functions.logger.info("Executing scheduled sendDailyFranchiseeLeadsReport function...");

    const db = admin.firestore();
    let recipients = ["ankith.ravindran@mailplus.com.au"];
    let frequency = "06:00";
    let fromAddress = "ankith.ravindran@mailplus.com.au";

    try {
      const configDoc = await db.collection("settings").doc("daily_franchisee_leads_report").get();
      if (configDoc.exists) {
        const data = configDoc.data();
        if (data) {
          if (Array.isArray(data.recipients) && data.recipients.length > 0) {
            recipients = data.recipients;
          }
          if (data.frequency) {
            frequency = data.frequency;
          }
          if (data.fromAddress) {
            fromAddress = data.fromAddress;
          }
        }
      }
    } catch (err) {
      functions.logger.error("Failed to load daily_franchisee_leads_report recipients list", err);
    }

    if (frequency === "disabled") {
      functions.logger.info("Daily franchisee leads report is disabled. Skipping execution.");
      return;
    }

    const sydneyHourStr = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      hour: "numeric",
      hour12: false
    }).format(new Date());

    const currentHour = parseInt(sydneyHourStr, 10);
    const targetHour = parseInt(frequency.split(":")[0], 10);

    if (currentHour !== targetHour) {
      functions.logger.info(`Current Sydney hour is ${currentHour}, target hour is ${targetHour}. Skipping execution.`);
      return;
    }

    const sydneyFormatter = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    });

    const now = new Date();
    now.setDate(now.getDate() - 1); // Yesterday

    const parts = sydneyFormatter.formatToParts(now);
    const day = parts.find(p => p.type === 'day')?.value;
    const month = parts.find(p => p.type === 'month')?.value;
    const year = parts.find(p => p.type === 'year')?.value;

    const dateString = `${day}-${month}-${year}`;

    try {
      await runFranchiseeLeadsReport(dateString, recipients, fromAddress);
    } catch (err) {
      functions.logger.error("Error executing daily franchisee leads report:", err);
    }
  });

/**
 * Executes Zee Gen Leads Auto Response for leads created yesterday
 */
export async function runZeeGenAutoResponseFunction(dateString?: string, testEmail?: string) {
  const db = admin.firestore();

  const usersSnap = await db.collection("users").get();
  const franchiseeUserIds = new Set<string>();
  const franchiseeUserEmails = new Set<string>();
  const franchiseeUserNames = new Set<string>();
  const userMapByEmail = new Map<string, any>();
  const userMapByUid = new Map<string, any>();

  usersSnap.docs.forEach(doc => {
    const u = doc.data() || {};
    userMapByUid.set(doc.id, u);
    if (u.email) {
      userMapByEmail.set(String(u.email).toLowerCase().trim(), u);
    }

    const role = (u.activeRole || u.role || '').toLowerCase().trim();
    const assignedRoles = (u.assignedRoles || []).map((r: any) => String(r).toLowerCase().trim());
    const isFranchisee = role === 'franchisee' || assignedRoles.includes('franchisee');

    if (isFranchisee) {
      franchiseeUserIds.add(doc.id);
      if (u.email) franchiseeUserEmails.add(String(u.email).toLowerCase().trim());
      const dName = u.displayName || `${u.firstName || ''} ${u.lastName || ''}`.trim();
      if (dName) franchiseeUserNames.add(String(dName).toLowerCase().trim());
    }
  });

  const sydneyFormatter = new Intl.DateTimeFormat("en-AU", {
    timeZone: "Australia/Sydney",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

  let d: number, m: number, y: number;

  if (dateString) {
    if (dateString.includes('-')) {
      const parts = dateString.split('-');
      if (parts[0].length === 4) {
        y = Number(parts[0]); m = Number(parts[1]); d = Number(parts[2]);
      } else {
        d = Number(parts[0]); m = Number(parts[1]); y = Number(parts[2]);
      }
    } else if (dateString.includes('/')) {
      const parts = dateString.split('/');
      d = Number(parts[0]); m = Number(parts[1]); y = Number(parts[2]);
    } else {
      throw new Error(`Invalid date format: ${dateString}`);
    }
  } else {
    const now = new Date();
    now.setDate(now.getDate() - 1); // Yesterday
    const parts = sydneyFormatter.formatToParts(now);
    d = Number(parts.find(p => p.type === 'day')?.value || '01');
    m = Number(parts.find(p => p.type === 'month')?.value || '01');
    y = Number(parts.find(p => p.type === 'year')?.value || '2026');
  }

  const targetStart = new Date(y, m - 1, d, 0, 0, 0, 0);
  const targetEnd = new Date(y, m - 1, d, 23, 59, 59, 999);
  const dateCreatedString = `${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}/${y}`;

  const threeDaysAgo = new Date();
  threeDaysAgo.setDate(threeDaysAgo.getDate() - 3);

  const q1 = await db.collection("leads").where("dateCreated", "==", dateCreatedString).get();
  const q2 = await db.collection("leads").where("createdAt", ">=", threeDaysAgo.toISOString()).get();
  const q3 = await db.collection("leads").where("createdAt", ">=", admin.firestore.Timestamp.fromDate(threeDaysAgo)).get();
  const q4 = await db.collection("leads").where("isZeeCreated", "==", true).get();

  const allLeadsMap = new Map<string, any>();
  q1.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  q2.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  q3.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  q4.docs.forEach(doc => allLeadsMap.set(doc.id, { id: doc.id, ...doc.data() }));
  const allLeads = Array.from(allLeadsMap.values());

  const filteredLeads = allLeads.filter(lead => {
    let isDateMatch = false;
    if (lead.dateCreated === dateCreatedString) {
      isDateMatch = true;
    } else if (lead.createdAt) {
      let createdDate: Date;
      if (typeof lead.createdAt.toDate === "function") {
        createdDate = lead.createdAt.toDate();
      } else {
        createdDate = new Date(lead.createdAt);
      }
      if (createdDate >= targetStart && createdDate <= targetEnd) {
        isDateMatch = true;
      }
    } else if (lead.dateLeadEntered) {
      if (lead.dateLeadEntered.includes("/")) {
        const [ld, lm, ly] = lead.dateLeadEntered.split("/");
        if (ld && lm && ly) {
          const enteredDate = new Date(Number(ly), Number(lm) - 1, Number(ld));
          if (enteredDate.getDate() === d && (enteredDate.getMonth() + 1) === m && enteredDate.getFullYear() === y) {
            isDateMatch = true;
          }
        }
      } else {
        const enteredDate = new Date(lead.dateLeadEntered);
        if (!isNaN(enteredDate.getTime()) && enteredDate >= targetStart && enteredDate <= targetEnd) {
          isDateMatch = true;
        }
      }
    }

    if (!isDateMatch) return false;

    if (lead.isZeeCreated === true) return true;

    const createdByRole = String(lead.createdByRole || lead.creatorRole || '').toLowerCase().trim();
    if (createdByRole === 'franchisee') return true;

    const sourceVal = String(lead.source || lead.leadSource || lead.customerSource || '').toLowerCase();
    if (sourceVal.includes('franchisee') || lead.leadSource === '-4') return true;

    const uid = String(lead.createdByUid || '').trim();
    if (uid && franchiseeUserIds.has(uid)) return true;

    const email = String(lead.createdByEmail || lead.creatorEmail || '').toLowerCase().trim();
    if (email && franchiseeUserEmails.has(email)) return true;

    const creatorName = String(lead.createdBy || lead.createdByName || lead.author || lead.creator || '').toLowerCase().trim();
    if (creatorName && (franchiseeUserNames.has(creatorName) || franchiseeUserEmails.has(creatorName))) return true;

    return false;
  });

  const franchiseeGroups = new Map<string, any[]>();
  filteredLeads.forEach(lead => {
    const franName = (lead.franchisee || lead.franchiseeName || "Unassigned Franchisee").trim();
    if (!franchiseeGroups.has(franName)) {
      franchiseeGroups.set(franName, []);
    }
    franchiseeGroups.get(franName)!.push(lead);
  });

  const templateSnap = await db.collection('marketing_templates')
    .where('name', '==', 'Zee Gen Leads - Auto Response')
    .limit(1)
    .get();

  let rawSubject = "Thanks for adding your leads to ProspectPlus";
  let rawBody = "";

  if (!templateSnap.empty) {
    const templateDoc = templateSnap.docs[0].data();
    if (templateDoc.subject) rawSubject = templateDoc.subject;
    if (templateDoc.body) rawBody = templateDoc.body;
  }

  const franchiseesSnap = await db.collection('franchisees').get();
  const franchiseeEmailMap = new Map<string, string>();
  franchiseesSnap.docs.forEach(doc => {
    const data = doc.data() || {};
    const nameKey = String(data.name || '').toLowerCase().trim();
    const email = data.email || data.mainContactEmail || data.contactEmail || '';
    if (nameKey && email) franchiseeEmailMap.set(nameKey, String(email).trim());
  });

  for (const [franchiseeName, leads] of franchiseeGroups.entries()) {
    let recipientEmail = testEmail ? testEmail.trim() : '';

    if (!recipientEmail) {
      const fNameLower = franchiseeName.toLowerCase().trim();
      recipientEmail = franchiseeEmailMap.get(fNameLower) || '';
      if (!recipientEmail && leads.length > 0) {
        recipientEmail = leads[0].createdByEmail || leads[0].creatorEmail || '';
      }
    }

    if (!recipientEmail) continue;

    let finalSubject = rawSubject
      .replace(/\{\{Franchisee\.Name\}\}/g, franchiseeName)
      .replace(/\{\{franchisee_name\}\}/gi, franchiseeName)
      .replace(/\{\{franchisee\}\}/gi, franchiseeName);

    let finalBody = rawBody
      .replace(/\{\{Franchisee\.Name\}\}/g, franchiseeName)
      .replace(/\{\{franchisee_name\}\}/gi, franchiseeName)
      .replace(/\{\{franchisee\}\}/gi, franchiseeName)
      .replace(/\{\{unsubscribe_link\}\}/g, '#');

    if (testEmail && franchiseeGroups.size > 1) {
      finalSubject = `${rawSubject} (Test - ${franchiseeName})`;
    }

    await sendAutomatedEmail({
      to: recipientEmail,
      subject: finalSubject,
      html: finalBody,
      customFrom: 'ankith.ravindran@mailplus.com.au'
    });
  }
}

/**
 * Scheduled Cloud Function that runs hourly and sends daily Zee Gen Leads Auto Response.
 */
export const sendDailyZeeGenAutoResponse = functions
  .region("australia-southeast1")
  .pubsub.schedule("0 * * * *")
  .timeZone("Australia/Sydney")
  .onRun(async (context) => {
    functions.logger.info("Executing scheduled sendDailyZeeGenAutoResponse function...");
    const sydneyHourStr = new Intl.DateTimeFormat("en-AU", {
      timeZone: "Australia/Sydney",
      hour: "numeric",
      hour12: false
    }).format(new Date());

    const currentHour = parseInt(sydneyHourStr, 10);
    if (currentHour !== 7) {
      functions.logger.info(`Current Sydney hour is ${currentHour}, target hour is 7. Skipping execution.`);
      return;
    }

    try {
      await runZeeGenAutoResponseFunction();
    } catch (err) {
      functions.logger.error("Error executing daily Zee Gen Auto Response function:", err);
    }
  });

function encryptLeadId(leadId: string): string {
  if (!leadId) return '';
  try {
    const SECRET = process.env.EXTERNAL_API_KEY || process.env.MAILPLUS_GENERAL_API_KEY || 'LocalMileSecKeyFallbackValue2026!!!';
    const key = crypto.createHash('sha256').update(SECRET).digest();
    const iv = crypto.randomBytes(16);
    const cipher = crypto.createCipheriv('aes-256-cbc', key, iv);
    let encrypted = cipher.update(leadId, 'utf8', 'hex');
    encrypted += cipher.final('hex');
    const token = iv.toString('hex') + ':' + encrypted;
    return Buffer.from(token, 'utf8').toString('base64')
      .replace(/=/g, '')
      .replace(/\+/g, '-')
      .replace(/\//g, '_');
  } catch (error) {
    console.error('Failed to encrypt lead ID:', error);
    return '';
  }
}

const SOF_ELIGIBLE_ITEM_IDS = new Set<string>([
  '24', '8912', '60', '61', '72', '8907', '8908', '8909', '8910', '8911',
  '138',
  '79', '76', '10793', '10794', '78', '77', '9223'
]);

const SOF_ELIGIBLE_CODES = new Set<string>([
  'ampo', 'ampo 10', 'ampo 2', 'ampo 3', 'ampo 4', 'ampo 5', 'ampo 6', 'ampo 7', 'ampo 8', 'ampo 9',
  'amstreet', 'am street',
  'package: ampo & h2h', 'package: ampo & pmpo', 'package: ampo & pmpo 2', 'package: ampo & pmpo 3',
  'package: ampo 2 po box', 'package: ampo, pmpo & eb', 'package: amst & ampo'
]);

function checkHasAmpo(data: any): boolean {
  if (!data) return false;
  const services = Array.isArray(data.services) 
    ? data.services 
    : Array.isArray(data.selectedServices) 
      ? data.selectedServices 
      : [];

  return services.some((s: any) => {
    if (!s) return false;
    if (typeof s === 'string') {
      const lower = s.trim().toLowerCase();
      if (SOF_ELIGIBLE_ITEM_IDS.has(s.trim()) || SOF_ELIGIBLE_CODES.has(lower)) return true;
      if (lower.startsWith('pmpo') || lower.includes('mail processing') || lower.includes('redirection') || lower === 'package: pmpo & eb') {
        return false;
      }
      if (lower.includes('amstreet') || lower.includes('am street') || lower === 'amst' || lower.includes('amst ') || lower.includes('pickup and delivery of street') || lower.includes('pick up and delivery of street')) {
        return true;
      }
      return lower.includes('ampo');
    }
    const itemId = String(s.netsuiteItemId || s.itemId || s.id || '').trim();
    if (itemId && SOF_ELIGIBLE_ITEM_IDS.has(itemId)) return true;
    const name = String(s.name || s.serviceName || s.code || s.netsuiteItemName || '').trim().toLowerCase();
    if (!name) return false;
    if (SOF_ELIGIBLE_CODES.has(name)) return true;
    if (name.startsWith('pmpo') || name.includes('mail processing') || name.includes('redirection') || name === 'package: pmpo & eb') {
      return false;
    }
    if (name.includes('amstreet') || name.includes('am street') || name === 'amst' || name.includes('amst ') || name.includes('pickup and delivery of street') || name.includes('pick up and delivery of street')) {
      return true;
    }
    return name.includes('ampo');
  });
}

function checkHasPostalAddress(data: any): boolean {
  if (!data) return false;
  if (data.postalAddress) {
    const p = data.postalAddress;
    if (p.street || p.address1 || p.city || p.zip) return true;
  }
  if (data.address) {
    const a = data.address;
    if (a.street || a.address1 || a.city || a.zip) return true;
  }
  return false;
}

/**
 * Scheduled Cloud Function that runs daily at midnight Sydney time
 * to automatically set expired Account Manager leaves to Available.
 */
export const checkExpiredAmLeave = functions
  .region("australia-southeast1")
  .pubsub.schedule("0 0 * * *")
  .timeZone("Australia/Sydney")
  .onRun(async () => {
    functions.logger.info("Executing checkExpiredAmLeave scheduled job...");
    const db = admin.firestore();
    const todayStr = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });

    try {
      const usersSnap = await db.collection("users").get();
      const batch = db.batch();
      let updatedCount = 0;

      for (const docSnap of usersSnap.docs) {
        const u = docSnap.data();
        const lp = u.leaveProfile;
        if (lp?.isOnLeave && lp.endDate && todayStr > lp.endDate) {
          const newProfile = {
            ...lp,
            isOnLeave: false,
            stopAssignment: false,
            startDate: '',
            endDate: '',
            backupAmName: '',
          };
          batch.update(docSnap.ref, { leaveProfile: newProfile });
          updatedCount++;
          functions.logger.info(`Auto-reverted expired leave to Available for user ${docSnap.id} (${u.displayName || u.email})`);
        }
      }

      if (updatedCount > 0) {
        await batch.commit();
        functions.logger.info(`Successfully reset ${updatedCount} expired AM leave profiles.`);
      } else {
        functions.logger.info("No expired AM leave profiles found.");
      }
    } catch (err) {
      functions.logger.error("Failed to check and reset expired AM leaves:", err);
    }
    return null;
  });




