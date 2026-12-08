import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { ServiceSelection } from '@/lib/types';
import { buildFranchiseeOutcomeEmailContent } from '@/lib/cancellation-franchisee-email-template';

export interface FranchiseeCancellationOutcomeData {
  outcome: 'Saved' | 'Cancelled' | 'Service Change';
  leadId: string;
  companyName: string;
  processedBy?: string;
  processedByEmail?: string;
  customFrom?: string;
  customTo?: string;
  customCc?: string;

  // Saved & Service Change customer specifics
  saveStrategy?: string;
  savedDate?: string;
  effectiveDate?: string;
  isFutureDated?: boolean;
  services?: ServiceSelection[];
  saveNotes?: string;
  serviceChangeNotes?: string;

  // Cancelled customer specifics
  cancellationTheme?: string;
  cancellationWhy?: string;
  cancellationReason?: string;
  cancellationDate?: string;
  trueServiceCancellationDate?: string;
  cancellationNotes?: string;

  baseUrl?: string;
}

/**
 * Resolves the franchisee email from Firestore using franchisee_id from the company/lead.
 */
export async function getFranchiseeInfoForLead(leadId: string, preloadedData?: any): Promise<{
  franchiseeId?: string;
  franchiseeName?: string;
  franchiseeContact?: string;
  franchiseeEmail?: string;
  franchiseeMobile?: string;
  address?: string;
  companyName?: string;
}> {
  let data = preloadedData;
  if (!data) {
    const compDoc = await adminDb.collection('companies').doc(leadId).get();
    const leadDoc = await adminDb.collection('leads').doc(leadId).get();
    data = (compDoc.exists ? compDoc.data() : leadDoc.data()) || {};
  }

  const franchiseeId = data.franchisee_id || data.franchiseeId || '';
  const franchiseeName = data.franchisee || data.franchiseeName || '';
  const companyName = data.companyName || '';
  
  // Format address
  const street = data.street || data.address1 || '';
  const city = data.city || data.suburb || '';
  const state = data.state || '';
  const zip = data.zip || data.postcode || '';
  const address = [street, city, state, zip].filter(Boolean).join(', ') || 'Address on file';

  let franData: any = null;

  // 1. Look up by franchisee_id (document ID or internalId)
  if (franchiseeId) {
    const docById = await adminDb.collection('franchisees').doc(String(franchiseeId)).get();
    if (docById.exists) {
      franData = docById.data();
    } else {
      const qById = await adminDb.collection('franchisees')
        .where('internalId', '==', String(franchiseeId))
        .limit(1)
        .get();
      if (!qById.empty) {
        franData = qById.docs[0].data();
      } else {
        const qByLower = await adminDb.collection('franchisees')
          .where('internalid', '==', String(franchiseeId))
          .limit(1)
          .get();
        if (!qByLower.empty) {
          franData = qByLower.docs[0].data();
        }
      }
    }
  }

  // 2. Fallback lookup by franchisee name if not found by ID
  if (!franData && franchiseeName) {
    const qByName = await adminDb.collection('franchisees')
      .where('name', '==', franchiseeName)
      .limit(1)
      .get();
    if (!qByName.empty) {
      franData = qByName.docs[0].data();
    }
  }

  const franchiseeEmail = franData?.email || data.franchiseeEmail || '';
  const franchiseeContact = franData?.mainContact || franData?.name || franchiseeName || 'Franchisee';
  const franchiseeMobile =
    franData?.mobile ||
    franData?.phone ||
    franData?.contactNumber ||
    franData?.contactPhone ||
    '';
  const resolvedName = franData?.name || franchiseeName || '';
  const resolvedFranchiseeId =
    franData?.internalId || franData?.id || franchiseeId || '';

  return {
    franchiseeId: String(resolvedFranchiseeId || ''),
    franchiseeName: resolvedName,
    franchiseeContact,
    franchiseeEmail,
    franchiseeMobile: String(franchiseeMobile || ''),
    address,
    companyName: companyName || data.companyName || 'Valued Customer',
  };
}

/**
 * Dispatches an automated email to the assigned Franchisee when a customer is Saved or Cancelled.
 */
export async function sendFranchiseeCancellationOutcomeEmail(
  payload: FranchiseeCancellationOutcomeData
): Promise<{ success: boolean; simulated?: boolean; recipient?: string; reason?: string }> {
  try {
    const {
      outcome,
      leadId,
      companyName: initialCompanyName,
      processedBy = 'Head Office Customer Success Team',
      processedByEmail,
      customFrom,
      customTo,
      customCc,
      saveStrategy,
      savedDate,
      effectiveDate,
      isFutureDated = false,
      services = [],
      saveNotes,
      serviceChangeNotes,
      cancellationTheme,
      cancellationWhy,
      cancellationReason,
      cancellationDate,
      trueServiceCancellationDate,
      cancellationNotes,
      baseUrl: rawBaseUrl,
    } = payload;

    const baseUrl = (rawBaseUrl || 'https://prospect.mailplus.com.au').replace(/\/$/, '');
    const companyDirectUrl = `${baseUrl}/companies/${leadId}`;
    const unsubscribeLink = `${baseUrl}/unsubscribe`;

    // Determine the sender (send as the processing staff member)
    const effectiveSenderEmail = processedByEmail && processedByEmail.includes('@') ? processedByEmail.trim() : 'sarah.hart@mailplus.com.au';
    const effectiveCustomFrom = customFrom || `${processedBy || 'MailPlus Customer Success'} <${effectiveSenderEmail}>`;

    // 1. Resolve franchisee details and email
    const franInfo = await getFranchiseeInfoForLead(leadId);
    const franchiseeEmail = franInfo.franchiseeEmail;

    // Use customTo if provided, fallback to franchiseeEmail
    const rawTo = (customTo && customTo.trim()) || franchiseeEmail || '';
    const cleanToList = rawTo.split(',').map(e => e.trim()).filter(Boolean);
    const to = cleanToList.join(', ');

    if (!to) {
      console.warn(`[CS Outcome Email] No recipient email specified or found for lead ${leadId} (${franInfo.franchiseeName || 'Unassigned'}). Skipping notification.`);
      return { success: false, reason: `No recipient email specified or found for lead ${leadId}` };
    }

    const defaultCc = 'mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au, alexandra.bathman@mailplus.com.au';
    const rawCc = customCc !== undefined ? customCc.trim() : defaultCc;
    const cleanCcList = rawCc ? rawCc.split(',').map(e => e.trim()).filter(Boolean) : [];
    const cc = cleanCcList.join(', ');

    const companyName = franInfo.companyName || initialCompanyName || 'Customer';
    const address = franInfo.address || 'Address on file';
    const greetingName = franInfo.franchiseeContact || franInfo.franchiseeName || 'Valued Team';

    const { subject, html } = buildFranchiseeOutcomeEmailContent({
      outcome,
      leadId,
      companyName,
      address,
      greetingName,
      franchiseeName: franInfo.franchiseeName || 'Assigned Territory',
      saveStrategy,
      savedDate,
      services,
      saveNotes,
      effectiveDate,
      isFutureDated,
      serviceChangeNotes,
      cancellationTheme,
      cancellationWhy,
      cancellationReason,
      cancellationDate,
      trueServiceCancellationDate,
      cancellationNotes,
      processedBy,
      baseUrl,
    });

    const sendRes = await sendPhysicalEmail({
      to,
      cc: cc || undefined,
      customFrom: effectiveCustomFrom,
      subject,
      html,
      leadId,
    });

    if (sendRes.success) {
      // Log email record and activity to company/lead timeline
      const nowIso = new Date().toISOString();
      const isSaved = outcome === 'Saved';
      const isServiceChange = outcome === 'Service Change';
      const outcomeLabel = isSaved ? 'Customer Retained' : isServiceChange ? 'Service Change Processed' : 'Service Cancellation';
      const emailLogRecord = {
        subject,
        bodyHtml: html,
        sentAt: nowIso,
        sender: effectiveSenderEmail,
        recipient: to,
        status: sendRes.simulated ? 'simulated' : 'sent',
      };
      const activityPayload = {
        type: 'Email',
        date: nowIso,
        notes: `Automated ${outcomeLabel} email sent to ${to}${cc ? ` [CC: ${cc}]` : ''}.`,
        author: processedBy || 'Customer Success System',
      };

      const compRef = adminDb.collection('companies').doc(leadId);
      const leadRef = adminDb.collection('leads').doc(leadId);
      const [compSnap, leadSnap] = await Promise.all([
        compRef.get(),
        leadRef.get(),
      ]);

      await Promise.all([
        compSnap.exists ? compRef.collection('emails').add(emailLogRecord) : Promise.resolve(),
        compSnap.exists ? compRef.collection('activity').add(activityPayload) : Promise.resolve(),
        leadSnap.exists ? leadRef.collection('emails').add(emailLogRecord) : Promise.resolve(),
        leadSnap.exists ? leadRef.collection('activity').add(activityPayload) : Promise.resolve(),
      ]);
    }

    return {
      success: sendRes.success,
      simulated: sendRes.simulated,
      recipient: to,
    };
  } catch (err: any) {
    console.error('[Franchisee Cancellation/Outcome Email Error]:', err);
    return { success: false, reason: err.message || 'Internal error dispatching email' };
  }
}
