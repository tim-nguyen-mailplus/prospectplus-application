import * as functions from 'firebase-functions/v1';
import * as admin from 'firebase-admin';
import fetch = require('node-fetch');

interface HierarchyReason {
  id: string;
  name: string;
}

interface HierarchyWhy {
  id: string;
  name: string;
  reasons: HierarchyReason[];
}

interface HierarchyTheme {
  id: string;
  name: string;
  whys: HierarchyWhy[];
}

const CANCELLATION_HIERARCHY: HierarchyTheme[] = [
  {
    id: "5",
    name: "Business Changes",
    whys: [
      { id: "3", name: "Closing the business", reasons: [{ id: "7", name: "Non-voluntary administration" }, { id: "6", name: "Voluntary administration" }, { id: "209", name: "Re-evaluation of business" }] },
      { id: "4", name: "Relocating the business", reasons: [{ id: "9", name: "Moving locations to a non-serviceable area" }, { id: "8", name: "Moving locations, service no longer required" }] },
      { id: "10", name: "Change of entity", reasons: [{ id: "17", name: "New owners signed new SCF" }, { id: "16", name: "New owners are not interested in services" }] },
      { id: "11", name: "Going electronic/Cashless", reasons: [{ id: "18", name: "No longer carrying cash/cheques" }] },
      { id: "12", name: "Closure of PO Box", reasons: [{ id: "21", name: "Low mail volumes / going paperless" }, { id: "19", name: "Moving to a non-serviceable area" }, { id: "20", name: "Unpaid PO Box - closed by Aus Post" }] },
      { id: "13", name: "Merging of offices", reasons: [{ id: "22", name: "Service in one location no longer required" }] },
      { id: "14", name: "Relocating - Aus Post Redirected", reasons: [{ id: "23", name: "Aus Post redirecting PO Box mail to new location" }] },
      { id: "15", name: "Relocation - New Franchisee", reasons: [{ id: "24", name: "Moving locations, signed new SCF" }] }
    ]
  },
  {
    id: "25",
    name: "Service & Quality Issues",
    whys: [
      { id: "31", name: "Shipping Quality Issues", reasons: [{ id: "34", name: "Damaged items" }, { id: "33", name: "Delayed deliveries" }] },
      { id: "32", name: "Issues with Operations", reasons: [{ id: "35", name: "Collection times" }, { id: "130", name: "Other feedback (i.e. Operator Issue)" }, { id: "36", name: "Conflicting views between franchisee and customer" }, { id: "37", name: "Sweep issues cannot resolve" }] },
      { id: "300", name: "Freight & Product Restrictions", reasons: [{ id: "301", name: "Dangerous/prohibited goods" }, { id: "302", name: "Ships items over 20kg" }, { id: "303", name: "Needs standard shipping" }, { id: "304", name: "Ships items internationally only" }, { id: "305", name: "Requires pallet freight / heavy cargo" }] }
    ]
  },
  {
    id: "26",
    name: "Cost & Financial",
    whys: [
      { id: "38", name: "Taking the service in-house", reasons: [{ id: "42", name: "Cutting costs" }, { id: "44", name: "Cost cutting and dissatisfied with MailPlus" }, { id: "43", name: "Volume of mail decreased" }] },
      { id: "39", name: "Payment issues", reasons: [{ id: "46", name: "Can no longer afford services" }, { id: "45", name: "Debt with MailPlus" }] },
      { id: "40", name: "Fuel Surcharge", reasons: [{ id: "48", name: "Product - Cannot be waived" }, { id: "47", name: "Service - Franchisee chose not to waive" }] },
      { id: "41", name: "Collection Fee", reasons: [{ id: "49", name: "Volume cannot justify free shipping" }] },
      { id: "310", name: "Pricing & Rates", reasons: [{ id: "311", name: "Price too high" }, { id: "312", name: "Rates not competitive vs current courier" }] }
    ]
  },
  {
    id: "27",
    name: "Competitive & Strategic",
    whys: [
      { id: "51", name: "Going to a competitor", reasons: [{ id: "58", name: "Cost savings" }, { id: "57", name: "Dissatisfied with service" }, { id: "56", name: "Value proposition" }, { id: "55", name: "Technology advantage" }] },
      { id: "50", name: "ShipMate Limitations", reasons: [{ id: "54", name: "Customer going to another platform" }, { id: "53", name: "Critical feature missing" }, { id: "52", name: "Other feedback (i.e. Integration)" }] },
      { id: "320", name: "IT & Systems Integration", reasons: [{ id: "321", name: "Needs IT integration that is not available" }, { id: "322", name: "Incompatible e-commerce / ERP platform" }] }
    ]
  },
  {
    id: "28",
    name: "Volume & Demand",
    whys: [
      { id: "59", name: "Shipping Volume Decreased", reasons: [{ id: "60", name: "Supply chain issues/disruptions" }, { id: "61", name: "Low consumer demand/business turnover" }, { id: "62", name: "Prefer standard low cost shipping" }] },
      { id: "330", name: "Lead Volume Constraints", reasons: [{ id: "331", name: "Volume too low / Under minimum requirement" }] }
    ]
  },
  {
    id: "29",
    name: "HO Administrative",
    whys: [
      { id: "65", name: "Head Office Cancelled", reasons: [{ id: "67", name: "Customer uncontactable for onboarding" }, { id: "210", name: "Duplicate Accounts" }, { id: "131", name: "Secure Cash / Neopost / Sendle / Dashback / RSEA" }, { id: "66", name: "Data Wash" }] },
      { id: "64", name: "Franchisee Reasons", reasons: [{ id: "68", name: "Customer behavioral issues" }, { id: "69", name: "Customer revenue not worth the travel" }, { id: "70", name: "Unable to do the banking" }] },
      { id: "63", name: "Merge Accounts", reasons: [{ id: "71", name: "There are 2 separate customers for departments" }] }
    ]
  },
  {
    id: "30",
    name: "Poor Engagement / Follow Up",
    whys: [
      { id: "76", name: "No Service", reasons: [{ id: "77", name: "Service did not start after signing SCF" }] },
      { id: "72", name: "Not responsive", reasons: [{ id: "73", name: "Customer is not engaging with HO after cancellation received" }, { id: "81", name: "No response to multiple phone/email follow-up attempts" }, { id: "82", name: "Unable to establish contact / gatekeeper blocking" }] },
      { id: "78", name: "Invalid Contact Information", reasons: [{ id: "79", name: "Phone number disconnected / invalid line" }, { id: "80", name: "Incorrect phone number provided / wrong contact" }] },
      { id: "83", name: "Customer Request / Preference", reasons: [{ id: "84", name: "Customer requested Do Not Call / Do Not Contact" }] },
      { id: "74", name: "Onboarding cancelled", reasons: [{ id: "75", name: "Customer went cold after signing SCF and/or cancelled onboarding" }] }
    ]
  }
];

function resolveHierarchyCodes(input: {
  theme?: string;
  themeId?: string;
  why?: string;
  whyId?: string;
  reason?: string;
  reasonId?: string;
}): { theme: string; themeId: string; why: string; whyId: string; reason: string; reasonId: string } {
  const norm = (str?: string) => (str || '').trim().toLowerCase();
  const themeInput = (input.theme || '').trim();
  const whyInput = (input.why || '').trim();
  const reasonInput = (input.reason || '').trim();

  const effectiveThemeId = input.themeId || (/^\d+$/.test(themeInput) ? themeInput : undefined);
  const effectiveWhyId = input.whyId || (/^\d+$/.test(whyInput) ? whyInput : undefined);
  const effectiveReasonId = input.reasonId || (/^\d+$/.test(reasonInput) ? reasonInput : undefined);

  const existingTheme = CANCELLATION_HIERARCHY.find(
    (t) => norm(t.name) === norm(themeInput) || (effectiveThemeId && t.id === String(effectiveThemeId))
  );

  const isGeneric = !themeInput || norm(themeInput) === 'prospect+' || norm(themeInput) === 'customer portal request' || norm(themeInput) === 'netsuite request' || norm(themeInput) === 'external request';

  if (existingTheme && !isGeneric) {
    const matchingWhy = existingTheme.whys.find((w) => norm(w.name) === norm(whyInput) || (effectiveWhyId && w.id === String(effectiveWhyId)));
    const matchingReason = matchingWhy?.reasons.find((r) => norm(r.name) === norm(reasonInput) || (effectiveReasonId && r.id === String(effectiveReasonId)));
    return {
      theme: existingTheme.name,
      themeId: existingTheme.id,
      why: matchingWhy ? matchingWhy.name : (whyInput || 'N/A'),
      whyId: matchingWhy ? matchingWhy.id : (effectiveWhyId || ''),
      reason: matchingReason ? matchingReason.name : (reasonInput || 'Other'),
      reasonId: matchingReason ? matchingReason.id : (effectiveReasonId || ''),
    };
  }

  for (const t of CANCELLATION_HIERARCHY) {
    for (const w of t.whys) {
      if (effectiveWhyId && w.id === String(effectiveWhyId)) {
        const matchingReason = w.reasons.find((r) => (effectiveReasonId && r.id === String(effectiveReasonId)) || norm(r.name) === norm(reasonInput));
        return {
          theme: t.name,
          themeId: t.id,
          why: w.name,
          whyId: w.id,
          reason: matchingReason ? matchingReason.name : (reasonInput || 'Other'),
          reasonId: matchingReason ? matchingReason.id : (effectiveReasonId || ''),
        };
      }
      for (const r of w.reasons) {
        if (effectiveReasonId && r.id === String(effectiveReasonId)) {
          return {
            theme: t.name,
            themeId: t.id,
            why: w.name,
            whyId: w.id,
            reason: r.name,
            reasonId: r.id,
          };
        }
      }
    }
  }

  const targetText = `${whyInput} ${reasonInput}`.toLowerCase();
  if (targetText.includes('wrong contact') || targetText.includes('wrong number') || targetText.includes('incorrect phone') || targetText.includes('contact is incorrect')) {
    return {
      theme: 'Poor Engagement / Follow Up',
      themeId: '30',
      why: 'Invalid Contact Information',
      whyId: '78',
      reason: reasonInput || 'Incorrect phone number provided / wrong contact',
      reasonId: '80',
    };
  }

  if (targetText.includes('disconnected')) {
    return {
      theme: 'Poor Engagement / Follow Up',
      themeId: '30',
      why: 'Invalid Contact Information',
      whyId: '78',
      reason: reasonInput || 'Phone number disconnected / invalid line',
      reasonId: '79',
    };
  }

  if (targetText.includes('no contact') || targetText.includes('not responsive') || targetText.includes('no response') || targetText.includes('gatekeeper')) {
    return {
      theme: 'Poor Engagement / Follow Up',
      themeId: '30',
      why: 'Not responsive',
      whyId: '72',
      reason: reasonInput || 'Unable to establish contact / gatekeeper blocking',
      reasonId: '82',
    };
  }

  for (const t of CANCELLATION_HIERARCHY) {
    for (const w of t.whys) {
      if (whyInput && (norm(w.name) === norm(whyInput) || norm(whyInput).includes(norm(w.name)) || norm(w.name).includes(norm(whyInput)))) {
        const matchingReason = w.reasons.find((r) => norm(r.name) === norm(reasonInput) || (effectiveReasonId && r.id === String(effectiveReasonId)));
        return {
          theme: t.name,
          themeId: t.id,
          why: w.name,
          whyId: w.id,
          reason: matchingReason ? matchingReason.name : (reasonInput || 'Other'),
          reasonId: matchingReason ? matchingReason.id : (effectiveReasonId || ''),
        };
      }
      for (const r of w.reasons) {
        if (reasonInput && (norm(r.name) === norm(reasonInput) || norm(reasonInput).includes(norm(r.name)) || norm(r.name).includes(norm(reasonInput)))) {
          return {
            theme: t.name,
            themeId: t.id,
            why: w.name,
            whyId: w.id,
            reason: r.name,
            reasonId: r.id,
          };
        }
      }
    }
  }

  return {
    theme: !isGeneric ? themeInput : 'Poor Engagement / Follow Up',
    themeId: effectiveThemeId || (!isGeneric ? '' : '30'),
    why: whyInput || 'N/A',
    whyId: effectiveWhyId || '',
    reason: reasonInput || 'Other',
    reasonId: effectiveReasonId || '',
  };
}

function normalizeDateToYmd(dateVal: any): string | null {
  if (!dateVal) return null;
  const str = String(dateVal).trim();
  if (!str) return null;

  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
  }

  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return parsed.toISOString().split('T')[0];
  }

  return null;
}

function getTomorrowDateSydney(): string {
  const sydneyFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todaySydneyStr = sydneyFormatter.format(new Date());
  const [y, m, d] = todaySydneyStr.split('-').map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1));
  return tomorrow.toISOString().split('T')[0];
}

/**
 * Scheduled Cloud Function running daily at 6:00 PM (Australia/Sydney).
 * Finds customers whose cancellation date is set for tomorrow,
 * ensuring they were processed via the ProspectPlus application (NOT via API).
 *
 * Changes signed customer status in Firestore and syncs to NetSuite (no email sent):
 *    - customerStatus: 'Lost Customer'
 *    - netsuiteLeadStatus: 'Customer - Lost'
 *    - status: 'Lost Customer'
 */
export const sendCancellationReminders = functions
  .region('australia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 300 })
  .pubsub.schedule('0 18 * * *')
  .timeZone('Australia/Sydney')
  .onRun(async () => {
    functions.logger.info('Executing scheduled sendCancellationReminders (Daily 6:00 PM Australia/Sydney)...');

    const db = admin.firestore();
    const tomorrowYmd = getTomorrowDateSydney();
    const nowIso = new Date().toISOString();

    const processedCustomerIds = new Set<string>();
    let processedCount = 0;

    // Helper to send outcome Customer - Lost to NetSuite Script 2514
    const sendOutcomeToNetSuite = async (payload: {
      leadId: string;
      linkedSalesRep?: string;
      processedBy?: string;
      cancellationTheme?: string;
      cancellationThemeId?: string;
      cancellationWhy?: string;
      cancellationWhyId?: string;
      cancellationReason?: string;
      cancellationReasonId?: string;
      cancellationDate?: string;
      cancellationNotes?: string;
    }) => {
      const baseUrl = 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl';
      const params = new URLSearchParams({
        script: '2514',
        deploy: '1',
        compid: '1048144',
        'ns-at': 'AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg',
        leadId: payload.leadId,
        outcome: 'Customer - Lost',
        salesRep: payload.linkedSalesRep || 'Unassigned',
      });
      if (payload.processedBy) params.append('processedBy', payload.processedBy);

      // Resolve codes (NetSuite list item internal IDs)
      const resolved = resolveHierarchyCodes({
        theme: payload.cancellationTheme,
        themeId: payload.cancellationThemeId,
        why: payload.cancellationWhy,
        whyId: payload.cancellationWhyId,
        reason: payload.cancellationReason,
        reasonId: payload.cancellationReasonId,
      });

      const themeCode = payload.cancellationThemeId || resolved.themeId || (payload.cancellationTheme && /^\d+$/.test(payload.cancellationTheme.trim()) ? payload.cancellationTheme.trim() : '');
      const whyCode = payload.cancellationWhyId || resolved.whyId || (payload.cancellationWhy && /^\d+$/.test(payload.cancellationWhy.trim()) ? payload.cancellationWhy.trim() : '');
      const reasonCode = payload.cancellationReasonId || resolved.reasonId || (payload.cancellationReason && /^\d+$/.test(payload.cancellationReason.trim()) ? payload.cancellationReason.trim() : '');

      // Send the code in cancellationTheme, cancellationWhy, cancellationReason
      if (themeCode || payload.cancellationTheme) {
        params.append('cancellationTheme', themeCode || payload.cancellationTheme || '');
        if (themeCode) params.append('cancellationThemeId', themeCode);
      }
      if (whyCode || payload.cancellationWhy) {
        params.append('cancellationWhy', whyCode || payload.cancellationWhy || '');
        if (whyCode) params.append('cancellationWhyId', whyCode);
      }
      if (reasonCode || payload.cancellationReason) {
        params.append('cancellationReason', reasonCode || payload.cancellationReason || '');
        if (reasonCode) params.append('cancellationReasonId', reasonCode);
      }
      if (resolved.theme) params.append('cancellationThemeName', resolved.theme);
      if (resolved.why) params.append('cancellationWhyName', resolved.why);
      if (resolved.reason) params.append('cancellationReasonName', resolved.reason);

      if (payload.cancellationDate) params.append('cancellationDate', payload.cancellationDate);
      if (payload.cancellationNotes) params.append('cancellationNotes', payload.cancellationNotes);

      const url = `${baseUrl}?${params.toString()}`;
      functions.logger.info(`[NetSuite Script 2514] Syncing Customer - Lost for lead ${payload.leadId} with codes: Theme=${themeCode}, Why=${whyCode}, Reason=${reasonCode}...`);
      try {
        const response = await fetch(url, { method: 'GET' });
        if (!response.ok) {
          const errText = await response.text();
          functions.logger.error(`[NetSuite Script 2514 Error] Status: ${response.status} Body: ${errText}`);
          return false;
        }
        functions.logger.info(`[NetSuite Script 2514 Success] Synced Customer - Lost for ${payload.leadId}`);
        return true;
      } catch (err: any) {
        functions.logger.error(`[NetSuite Script 2514 Exception] Failed for ${payload.leadId}:`, err);
        return false;
      }
    };

    // Helper to update signed customer status in companies/leads
    const transitionCustomerToLost = async (
      customerId: string,
      cancellationDate: string,
      processedBy: string,
      details: {
        theme?: string;
        themeId?: string;
        why?: string;
        whyId?: string;
        reason?: string;
        reasonId?: string;
        notes?: string;
        linkedSalesRep?: string;
      }
    ) => {
      const compRef = db.collection('companies').doc(customerId);
      const leadRef = db.collection('leads').doc(customerId);

      const [compDoc, leadDoc] = await Promise.all([
        compRef.get().catch(() => null),
        leadRef.get().catch(() => null),
      ]);

      const docData = compDoc?.data() || leadDoc?.data() || {};
      const rep = details.linkedSalesRep || docData.salesRepAssigned || docData.accountManagerAssigned || 'Unassigned';

      const statusUpdates: Record<string, any> = {
        customerStatus: 'Lost Customer',
        status: 'Lost Customer',
        netsuiteLeadStatus: 'Customer - Lost',
        cancellationRequested: false,
        scheduledCancellation: null,
        cancellationdate: cancellationDate,
        cancellationDate: cancellationDate,
        cancellationProcessedAt: nowIso,
        cancellationProcessedBy: processedBy || 'System (Cancellation Scheduled Job)',
        serviceCancelledOnDate: nowIso,
        serviceCancelledBy: processedBy || 'System (Cancellation Scheduled Job)',
        updatedAt: nowIso,
      };

      const activityNotes = `Scheduled cancellation taking effect tomorrow (${cancellationDate}). Customer status updated to 'Lost Customer' and netsuiteLeadStatus to 'Customer - Lost'. NetSuite Script 2514 called. Theme: ${details.theme || 'N/A'}, Why: ${details.why || 'N/A'}, Reason: ${details.reason || 'N/A'}.`;

      if (compDoc && compDoc.exists) {
        await compRef.update(statusUpdates).catch((err) =>
          functions.logger.warn(`Error updating company ${customerId} status:`, err)
        );
        await compRef.collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: activityNotes,
          author: processedBy || 'System (Cancellation Scheduled Job)',
          createdAt: nowIso,
        }).catch(() => {});
      }

      if (leadDoc && leadDoc.exists) {
        await leadRef.update(statusUpdates).catch((err) =>
          functions.logger.warn(`Error updating lead ${customerId} status:`, err)
        );
        await leadRef.collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: activityNotes,
          author: processedBy || 'System (Cancellation Scheduled Job)',
          createdAt: nowIso,
        }).catch(() => {});
      }

      // Call NetSuite Script 2514 at the same time the ProspectPlus system gets updated
      await sendOutcomeToNetSuite({
        leadId: customerId,
        linkedSalesRep: rep,
        processedBy: processedBy || 'System (Cancellation Scheduled Job)',
        cancellationTheme: details.theme,
        cancellationThemeId: details.themeId,
        cancellationWhy: details.why,
        cancellationWhyId: details.whyId,
        cancellationReason: details.reason,
        cancellationReasonId: details.reasonId,
        cancellationDate,
        cancellationNotes: details.notes,
      });
    };

    // 1. Scan cs_requests
    try {
      const csSnap = await db.collection('cs_requests').where('requestType', '==', 'cancellation').get();
      for (const docSnap of csSnap.docs) {
        const data = docSnap.data();
        const cancelDate = normalizeDateToYmd(data.cancellationDate || data.trueServiceCancellationDate);
        if (cancelDate !== tomorrowYmd) continue;

        const processedBy = String(data.processedBy || data.capturedBy || data.author || '').trim();
        if (processedBy.toUpperCase() === 'API' || data.source === 'api') continue;
        if (data.cancellationReminderSent === true || data.notificationEmailSent === true) continue;

        const customerId = data.leadId || docSnap.id;
        if (processedCustomerIds.has(customerId)) continue;
        processedCustomerIds.add(customerId);

        const effectiveCancelDate = data.cancellationDate || tomorrowYmd;

        const resolved = resolveHierarchyCodes({
          theme: data.cancellationTheme,
          themeId: data.cancellationThemeId,
          why: data.cancellationWhy || data.cancellationCategory,
          whyId: data.cancellationWhyId,
          reason: data.cancellationReason,
          reasonId: data.cancellationReasonId,
        });

        // STEP 1: Update customer status to Lost Customer / Customer - Lost in DB first
        await transitionCustomerToLost(
          customerId,
          effectiveCancelDate,
          processedBy,
          {
            theme: resolved.theme,
            themeId: resolved.themeId,
            why: resolved.why,
            whyId: resolved.whyId,
            reason: resolved.reason,
            reasonId: resolved.reasonId,
            notes: data.cancellationNotes || data.notes || '',
            linkedSalesRep: data.salesRepAssigned || data.accountManagerAssigned,
          }
        );

        await docSnap.ref.update({
          status: 'Cancelled',
          cancellationReminderSent: true,
          cancellationReminderSentAt: nowIso,
          updatedAt: nowIso,
        });

        processedCount++;
      }
    } catch (err) {
      functions.logger.error('Error scanning cs_requests for cancellation reminders:', err);
    }

    // 2. Scan cancellations collection
    try {
      const cancelSnap = await db.collection('cancellations').get();
      for (const docSnap of cancelSnap.docs) {
        const data = docSnap.data();
        const cancelDate = normalizeDateToYmd(data.cancellationDate || data.trueServiceCancellationDate);
        if (cancelDate !== tomorrowYmd) continue;

        const processedBy = String(data.processedBy || data.capturedBy || data.serviceCancelledBy || '').trim();
        if (processedBy.toUpperCase() === 'API' || data.source === 'api') continue;
        if (data.cancellationReminderSent === true) continue;

        const customerId = data.leadId || docSnap.id;
        if (processedCustomerIds.has(customerId)) {
          await docSnap.ref.update({ cancellationReminderSent: true, cancellationReminderSentAt: nowIso }).catch(() => {});
          continue;
        }
        processedCustomerIds.add(customerId);

        const effectiveCancelDate = data.cancellationDate || tomorrowYmd;

        const resolved = resolveHierarchyCodes({
          theme: data.cancellationTheme,
          themeId: data.cancellationThemeId,
          why: data.cancellationWhy || data.cancellationCategory,
          whyId: data.cancellationWhyId,
          reason: data.cancellationReason,
          reasonId: data.cancellationReasonId,
        });

        // Update customer status in DB and sync to NetSuite (no email sent)
        await transitionCustomerToLost(
          customerId,
          effectiveCancelDate,
          processedBy,
          {
            theme: resolved.theme,
            themeId: resolved.themeId,
            why: resolved.why,
            whyId: resolved.whyId,
            reason: resolved.reason,
            reasonId: resolved.reasonId,
            notes: data.cancellationNotes || data.notes || '',
            linkedSalesRep: data.salesRepAssigned || data.accountManagerAssigned,
          }
        );

        await docSnap.ref.update({
          status: 'Cancelled',
          cancellationReminderSent: true,
          cancellationReminderSentAt: nowIso,
          updatedAt: nowIso,
        });

        processedCount++;
      }
    } catch (err) {
      functions.logger.error('Error scanning cancellations for reminders:', err);
    }

    // 3. Scan companies and leads collections
    for (const colName of ['companies', 'leads'] as const) {
      try {
        const snap = await db.collection(colName).where('scheduledCancellation', '!=', null).get();
        for (const docSnap of snap.docs) {
          const data = docSnap.data() || {};
          const sched = data.scheduledCancellation;
          if (!sched || !sched.cancellationDate) continue;

          const cancelDate = normalizeDateToYmd(sched.cancellationDate);
          if (cancelDate !== tomorrowYmd) continue;

          const processedBy = String(sched.processedBy || data.cancellationProcessedBy || data.serviceCancelledBy || '').trim();
          if (processedBy.toUpperCase() === 'API' || data.source === 'api') continue;
          if (sched.reminderSent === true || data.cancellationReminderSent === true) continue;

          const customerId = docSnap.id;
          if (processedCustomerIds.has(customerId)) {
            await docSnap.ref.update({
              'scheduledCancellation.reminderSent': true,
              cancellationReminderSent: true,
              cancellationReminderSentAt: nowIso,
            }).catch(() => {});
            continue;
          }
          processedCustomerIds.add(customerId);

          const effectiveCancelDate = sched.cancellationDate || tomorrowYmd;

          const resolved = resolveHierarchyCodes({
            theme: sched.cancellationTheme || data.cancellationTheme,
            themeId: sched.cancellationThemeId || data.cancellationThemeId,
            why: sched.cancellationCategory || sched.cancellationWhy || data.cancellationCategory,
            whyId: sched.cancellationWhyId || data.cancellationWhyId,
            reason: sched.cancellationReason || data.cancellationReason,
            reasonId: sched.cancellationReasonId || data.cancellationReasonId,
          });

          // STEP 1: Update customer status in DB first
          await transitionCustomerToLost(
            customerId,
            effectiveCancelDate,
            processedBy,
            {
              theme: resolved.theme,
              themeId: resolved.themeId,
              why: resolved.why,
              whyId: resolved.whyId,
              reason: resolved.reason,
              reasonId: resolved.reasonId,
              notes: sched.notes || data.cancellationNotes || '',
              linkedSalesRep: sched.linkedSalesRep || data.salesRepAssigned || data.accountManagerAssigned,
            }
          );

          await docSnap.ref.update({
            'scheduledCancellation.reminderSent': true,
            cancellationReminderSent: true,
            cancellationReminderSentAt: nowIso,
            updatedAt: nowIso,
          });

          processedCount++;
        }
      } catch (err) {
        functions.logger.error(`Error scanning ${colName} for cancellation reminders:`, err);
      }
    }

    functions.logger.info(`sendCancellationReminders completed. Updated status for ${processedCount} cancellation(s) for tomorrow (${tomorrowYmd}) (no emails sent).`);
    return null;
  });

/**
 * Scheduled Cloud Function running daily at 12:05 AM (Australia/Sydney)
 * to trigger the Next.js transition cron (/api/cron/process-scheduled-service-changes),
 * which promotes due scheduled service changes and processes due/overdue
 * scheduled cancellations (marking Lost Customer, calling NetSuite Script 2514,
 * and running MailPlus / LPO deactivation).
 */
export const processScheduledTransitionsDaily = functions
  .region('australia-southeast1')
  .runWith({ memory: '512MB', timeoutSeconds: 540 })
  .pubsub.schedule('5 0 * * *')
  .timeZone('Australia/Sydney')
  .onRun(async () => {
    const appUrl = process.env.NEXT_PUBLIC_APP_URL || 'https://prospectplus.com.au';
    const cronSecret = process.env.CRON_SECRET || 'prospectplus-cron-secret';
    const targetUrl = `${appUrl}/api/cron/process-scheduled-service-changes`;

    functions.logger.info(`Executing scheduled processScheduledTransitionsDaily (12:05 AM Australia/Sydney) -> ${targetUrl}`);

    const response = await fetch(targetUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${cronSecret}`,
        'Content-Type': 'application/json',
      },
    });

    const responseText = await response.text();
    if (!response.ok) {
      functions.logger.error(`processScheduledTransitionsDaily failed (${response.status}):`, responseText);
      throw new Error(`Scheduled transitions cron failed with HTTP ${response.status}: ${responseText}`);
    }

    functions.logger.info('processScheduledTransitionsDaily completed:', responseText);
    return null;
  });
