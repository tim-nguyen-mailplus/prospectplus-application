import { adminDb } from '@/services/firebase-server';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import { resolveCancellationHierarchy } from '@/lib/cancellation-reasons-mapper';
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy';

/**
 * Normalizes varied date strings (YYYY-MM-DD, D/M/YYYY, DD/MM/YYYY, ISO) to YYYY-MM-DD.
 */
export function normalizeDateToYmd(dateVal: any): string | null {
  if (!dateVal) return null;
  const str = String(dateVal).trim();
  if (!str) return null;

  // DD/MM/YYYY or D/M/YYYY
  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  // YYYY-MM-DD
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

/**
 * Calculates tomorrow's calendar date in Australia/Sydney timezone as YYYY-MM-DD.
 */
export function getTomorrowDateSydney(): string {
  const sydneyFormatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const todaySydneyStr = sydneyFormatter.format(new Date()); // e.g. "2026-11-10"
  const [y, m, d] = todaySydneyStr.split('-').map(Number);
  const tomorrow = new Date(Date.UTC(y, m - 1, d + 1));
  return tomorrow.toISOString().split('T')[0]; // "2026-11-11"
}

export interface CancellationReminderResult {
  processedCount: number;
  tomorrowDate: string;
  sentReminders: Array<{
    id: string;
    companyName: string;
    cancellationDate: string;
    processedBy?: string;
  }>;
}

/**
 * Helper to update the signed customer's status in companies and leads:
 * - customerStatus: 'Lost Customer'
 * - netsuiteLeadStatus: 'Customer - Lost'
 * - status: 'Lost Customer'
 * Also attempts to sync the Customer - Lost outcome to NetSuite Script 2514.
 */
async function transitionCustomerToLost(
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
) {
  const nowIso = new Date().toISOString();
  const compRef = adminDb.collection('companies').doc(customerId);
  const leadRef = adminDb.collection('leads').doc(customerId);

  const [compDoc, leadDoc] = await Promise.all([
    compRef.get().catch(() => null),
    leadRef.get().catch(() => null),
  ]);

  const existingData = (compDoc?.exists ? compDoc.data() : leadDoc?.data()) || {};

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

  const activityNotes = `Cancellation taking effect tomorrow (${cancellationDate}). Customer status updated to 'Lost Customer' and netsuiteLeadStatus to 'Customer - Lost'. Theme: ${details.theme || 'N/A'}, Why: ${details.why || 'N/A'}, Reason: ${details.reason || 'N/A'}.`;

  if (compDoc && compDoc.exists) {
    await compRef.update(statusUpdates).catch((err) =>
      console.warn(`[Cancellation Reminder] Error updating company ${customerId}:`, err)
    );
    await compRef
      .collection('activity')
      .add({
        type: 'Update',
        date: nowIso,
        notes: activityNotes,
        author: processedBy || 'System (Cancellation Scheduled Job)',
        createdAt: nowIso,
      })
      .catch(() => {});
  }

  if (leadDoc && leadDoc.exists) {
    await leadRef.update(statusUpdates).catch((err) =>
      console.warn(`[Cancellation Reminder] Error updating lead ${customerId}:`, err)
    );
    await leadRef
      .collection('activity')
      .add({
        type: 'Update',
        date: nowIso,
        notes: activityNotes,
        author: processedBy || 'System (Cancellation Scheduled Job)',
        createdAt: nowIso,
      })
      .catch(() => {});
  }

  // Attempt sync to NetSuite (Script 2514)
  try {
    const rep =
      details.linkedSalesRep ||
      existingData.salesRepAssigned ||
      existingData.accountManagerAssigned ||
      'Unassigned';
    await sendFieldSalesOutcomeToNetSuite({
      leadId: customerId,
      outcome: 'Customer - Lost',
      linkedSalesRep: rep,
      processedBy: processedBy || 'System (Cancellation Scheduled Job)',
      cancellationTheme: details.theme || '',
      cancellationThemeId: details.themeId,
      cancellationWhy: details.why || '',
      cancellationWhyId: details.whyId,
      cancellationReason: details.reason || 'Other',
      cancellationReasonId: details.reasonId,
      cancellationDate,
      cancellationNotes: details.notes || '',
    });
  } catch (nsErr) {
    console.warn(`[Cancellation Reminder] NetSuite outcome sync notice for ${customerId}:`, nsErr);
  }
}

/**
 * Scans cancellations and scheduled customer records for cancellations taking effect tomorrow.
 * 1. Changes the customer status first (customerStatus -> Lost Customer, netsuiteLeadStatus -> Customer - Lost).
 * 2. And then dispatches the notification email.
 * Only processes records submitted via the ProspectPlus application (NOT via API).
 * Scheduled to run daily at 6:00 PM Australia/Sydney time on the day before the cancellation date.
 */
export async function sendDueCancellationReminderEmails(): Promise<CancellationReminderResult> {
  const tomorrowYmd = getTomorrowDateSydney();
  const nowIso = new Date().toISOString();
  const sentReminders: CancellationReminderResult['sentReminders'] = [];
  const processedCustomerIds = new Set<string>();

  console.log(`[Cancellation Reminder Service] Running check for cancellations effective tomorrow: ${tomorrowYmd}...`);

  // 1. Check 'cs_requests' collection (Customer Success Hub cancellations)
  try {
    const csSnap = await adminDb
      .collection('cs_requests')
      .where('requestType', '==', 'cancellation')
      .get();

    for (const docSnap of csSnap.docs) {
      const data = docSnap.data();
      const cancelDateYmd = normalizeDateToYmd(data.cancellationDate || data.trueServiceCancellationDate);

      if (cancelDateYmd !== tomorrowYmd) {
        continue;
      }

      // Check if processed via API
      const processedBy = String(data.processedBy || data.capturedBy || data.author || '').trim();
      const isApi = processedBy.toUpperCase() === 'API' || data.source === 'api';
      if (isApi) {
        continue;
      }

      // Skip if reminder already sent
      if (data.cancellationReminderSent === true || data.notificationEmailSent === true) {
        continue;
      }

      const customerId = data.leadId || docSnap.id;
      if (processedCustomerIds.has(customerId)) {
        continue;
      }
      processedCustomerIds.add(customerId);

      const resolved = resolveCancellationHierarchy({
        theme: data.cancellationTheme,
        why: data.cancellationWhy || data.cancellationCategory,
        reason: data.cancellationReason,
      });

      const effectiveCancelDate = data.cancellationDate || tomorrowYmd;
      const effectiveTrueDate = data.trueServiceCancellationDate || data.cancellationDate || tomorrowYmd;
      const notes = data.cancellationNotes || data.notes || '';

      // STEP 1: Change status of the signed customer in the database first
      await transitionCustomerToLost(customerId, effectiveCancelDate, processedBy, {
        theme: resolved.theme,
        themeId: resolved.themeId,
        why: resolved.why,
        whyId: resolved.whyId,
        reason: resolved.reason,
        reasonId: resolved.reasonId,
        notes,
        linkedSalesRep: data.salesRepAssigned || data.accountManagerAssigned,
      });

      // Update cs_requests doc status
      await docSnap.ref.update({
        status: 'Cancelled',
        cancellationReminderSent: true,
        cancellationReminderSentAt: nowIso,
        updatedAt: nowIso,
      });

      // STEP 2: And then send out the email
      await sendCSRequestNotificationEmail({
        requestType: 'cancellation',
        leadId: data.leadId,
        prospectPlusId: data.prospectPlusId,
        netsuiteId: data.netsuiteId,
        companyName: data.companyName || 'Unknown Company',
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        requestedBy: data.requestedBy || data.contactName,
        capturedBy: data.capturedBy || processedBy,
        cancellationTheme: resolved.theme,
        cancellationWhy: resolved.why,
        cancellationReason: resolved.reason,
        cancellationDate: effectiveCancelDate,
        trueServiceCancellationDate: effectiveTrueDate,
        cancellationNotes: notes,
        notes,
        processedBy,
        subjectPrefix: 'Cancellation Notice (Tomorrow)',
      });

      sentReminders.push({
        id: customerId,
        companyName: data.companyName,
        cancellationDate: effectiveCancelDate,
        processedBy,
      });
    }
  } catch (csErr) {
    console.error('[Cancellation Reminder Service] Error scanning cs_requests:', csErr);
  }

  // 2. Check 'cancellations' collection
  try {
    const cancelSnap = await adminDb.collection('cancellations').get();

    for (const docSnap of cancelSnap.docs) {
      const data = docSnap.data();
      const cancelDateYmd = normalizeDateToYmd(data.cancellationDate || data.trueServiceCancellationDate);

      if (cancelDateYmd !== tomorrowYmd) {
        continue;
      }

      const processedBy = String(data.processedBy || data.capturedBy || data.serviceCancelledBy || '').trim();
      const isApi = processedBy.toUpperCase() === 'API' || data.source === 'api';
      if (isApi) {
        continue;
      }

      if (data.cancellationReminderSent === true) {
        continue;
      }

      const customerId = data.leadId || docSnap.id;
      if (processedCustomerIds.has(customerId)) {
        await docSnap.ref.update({ cancellationReminderSent: true, cancellationReminderSentAt: nowIso }).catch(() => {});
        continue;
      }
      processedCustomerIds.add(customerId);

      const resolved = resolveCancellationHierarchy({
        theme: data.cancellationTheme,
        why: data.cancellationWhy || data.cancellationCategory,
        reason: data.cancellationReason,
      });

      const effectiveCancelDate = data.cancellationDate || tomorrowYmd;
      const effectiveTrueDate = data.trueServiceCancellationDate || data.cancellationDate || tomorrowYmd;
      const notes = data.cancellationNotes || data.notes || '';

      // STEP 1: Change status of the signed customer in the database first
      await transitionCustomerToLost(customerId, effectiveCancelDate, processedBy, {
        theme: resolved.theme,
        themeId: resolved.themeId,
        why: resolved.why,
        whyId: resolved.whyId,
        reason: resolved.reason,
        reasonId: resolved.reasonId,
        notes,
      });

      await docSnap.ref.update({
        status: 'Cancelled',
        cancellationReminderSent: true,
        cancellationReminderSentAt: nowIso,
        updatedAt: nowIso,
      });

      // STEP 2: And then send out the email
      await sendCSRequestNotificationEmail({
        requestType: 'cancellation',
        leadId: data.leadId,
        prospectPlusId: data.prospectPlusId,
        netsuiteId: data.netsuiteId,
        companyName: data.companyName || 'Unknown Company',
        contactName: data.contactName,
        contactEmail: data.contactEmail,
        contactPhone: data.contactPhone,
        requestedBy: data.requestedBy || data.contactName,
        capturedBy: data.capturedBy || processedBy,
        cancellationTheme: resolved.theme,
        cancellationWhy: resolved.why,
        cancellationReason: resolved.reason,
        cancellationDate: effectiveCancelDate,
        trueServiceCancellationDate: effectiveTrueDate,
        cancellationNotes: notes,
        notes,
        processedBy,
        subjectPrefix: 'Cancellation Notice (Tomorrow)',
      });

      sentReminders.push({
        id: customerId,
        companyName: data.companyName,
        cancellationDate: effectiveCancelDate,
        processedBy,
      });
    }
  } catch (cancelErr) {
    console.error('[Cancellation Reminder Service] Error scanning cancellations:', cancelErr);
  }

  // 3. Check 'companies' and 'leads' collections (scheduledCancellation field)
  const collections = ['companies', 'leads'] as const;
  for (const colName of collections) {
    try {
      const snap = await adminDb
        .collection(colName)
        .where('scheduledCancellation', '!=', null)
        .get();

      for (const docSnap of snap.docs) {
        const data = docSnap.data() || {};
        const schedCancel = data.scheduledCancellation;
        if (!schedCancel || !schedCancel.cancellationDate) continue;

        const cancelDateYmd = normalizeDateToYmd(schedCancel.cancellationDate);
        if (cancelDateYmd !== tomorrowYmd) {
          continue;
        }

        const processedBy = String(schedCancel.processedBy || data.cancellationProcessedBy || data.serviceCancelledBy || '').trim();
        const isApi = processedBy.toUpperCase() === 'API' || data.source === 'api';
        if (isApi) {
          continue;
        }

        if (schedCancel.reminderSent === true || data.cancellationReminderSent === true) {
          continue;
        }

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

        const resolved = resolveCancellationHierarchy({
          theme: schedCancel.cancellationTheme || data.cancellationTheme,
          why: schedCancel.cancellationCategory || schedCancel.cancellationWhy || data.cancellationCategory,
          reason: schedCancel.cancellationReason || data.cancellationReason,
        });

        const effectiveCancelDate = schedCancel.cancellationDate || tomorrowYmd;
        const notes = schedCancel.notes || data.cancellationNotes || '';

        // STEP 1: Change status of the signed customer in the database first
        await transitionCustomerToLost(customerId, effectiveCancelDate, processedBy, {
          theme: resolved.theme,
          themeId: resolved.themeId,
          why: resolved.why,
          whyId: resolved.whyId,
          reason: resolved.reason,
          reasonId: resolved.reasonId,
          notes,
          linkedSalesRep: schedCancel.linkedSalesRep || data.salesRepAssigned,
        });

        await docSnap.ref.update({
          'scheduledCancellation.reminderSent': true,
          cancellationReminderSent: true,
          cancellationReminderSentAt: nowIso,
          updatedAt: nowIso,
        });

        // STEP 2: And then send out the email
        await sendCSRequestNotificationEmail({
          requestType: 'cancellation',
          leadId: customerId,
          prospectPlusId: data.prospectPlusId || customerId,
          netsuiteId: schedCancel.netsuiteId || data.netsuiteId,
          companyName: data.companyName || schedCancel.companyName || 'Unknown Company',
          contactName: data.contacts?.[0]?.name || data.contactName,
          contactEmail: data.customerServiceEmail || data.email,
          contactPhone: data.customerPhone || data.phone,
          requestedBy: schedCancel.requestedBy || data.contacts?.[0]?.name,
          capturedBy: processedBy,
          cancellationTheme: resolved.theme,
          cancellationWhy: resolved.why,
          cancellationReason: resolved.reason,
          cancellationDate: effectiveCancelDate,
          trueServiceCancellationDate: effectiveCancelDate,
          cancellationNotes: notes,
          notes,
          processedBy,
          subjectPrefix: 'Cancellation Notice (Tomorrow)',
        });

        sentReminders.push({
          id: customerId,
          companyName: data.companyName || schedCancel.companyName,
          cancellationDate: effectiveCancelDate,
          processedBy,
        });
      }
    } catch (colErr) {
      console.error(`[Cancellation Reminder Service] Error scanning ${colName}:`, colErr);
    }
  }

  console.log(`[Cancellation Reminder Service] Completed. Transitioned and sent ${sentReminders.length} reminder(s) for ${tomorrowYmd}.`);
  return {
    processedCount: sentReminders.length,
    tomorrowDate: tomorrowYmd,
    sentReminders,
  };
}
