import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import {
  AccountsEnquiry,
  AccountsEnquiryChannel,
  AccountsEnquiryStatus,
  AccountsEnquiryTimelineEntry,
  AccountsEnquiryType,
  SarahFollowUpAttempt,
  SarahFollowUpOutcome,
  StraightToSarahReason,
} from './accounts-enquiry-types';
import {
  calculateWeeklyEnquiryMetrics,
  DEFAULT_CURRENT_FUEL_SURCHARGE_RATE,
  DEFAULT_OFFERED_FUEL_SURCHARGE_RATE,
  evaluateStraightToSarah,
  getStatusMetadata,
} from './accounts-enquiry-helper';
import {
  buildOffer228EmailHtml,
  buildOfferAcceptedConfirmationEmailHtml,
  buildStaffRateUpdatedEmailHtml,
  buildStandardExplanationEmailHtml,
  getDefaultEmailSubject,
} from './accounts-enquiry-email';

const COLLECTION = 'accounts_enquiries';
const ACCOUNTS_STAFF_EMAIL = 'accounts@mailplus.com.au';
const SARAH_EMAIL = 'sarah.hart@mailplus.com.au';
const ALEX_EMAIL = 'alexandra.bathman@mailplus.com.au';

function createTimelineEntry(
  action: string,
  actor: string,
  details?: string
): AccountsEnquiryTimelineEntry {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    timestamp: new Date().toISOString(),
    action,
    actor,
    ...(details ? { details } : {}),
  };
}

function parseMonthlySpend(data: Record<string, any> | undefined): number {
  if (!data) return 0;
  const candidates = [
    data.monthlySpend,
    data.mrr,
    data.totalMonthlySpend,
    data.estimatedMonthlySpend,
    data.lastInvoiceTotal,
  ];
  for (const val of candidates) {
    const num = Number(val);
    if (!Number.isNaN(num) && num > 0) return num;
  }
  return 0;
}

function parseFuelSurchargeRate(data: Record<string, any> | undefined): number {
  if (!data) return DEFAULT_CURRENT_FUEL_SURCHARGE_RATE;
  const raw =
    data.serviceFuelSurchargeValue ??
    data.fuelSurchargePercent ??
    data.serviceFuelSurcharge;
  if (typeof raw === 'number' && !Number.isNaN(raw) && raw > 0) return raw;
  if (typeof raw === 'string') {
    const parsed = parseFloat(raw.replace('%', '').trim());
    if (!Number.isNaN(parsed) && parsed > 0) return parsed;
  }
  return DEFAULT_CURRENT_FUEL_SURCHARGE_RATE;
}

async function resolveCustomerRecord(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  contactEmail?: string;
}): Promise<{
  leadId?: string;
  targetCollection?: 'companies' | 'leads';
  data?: Record<string, any>;
}> {
  if (input.leadId) {
    const compSnap = await adminDb.collection('companies').doc(input.leadId).get();
    if (compSnap.exists) {
      return { leadId: compSnap.id, targetCollection: 'companies', data: compSnap.data() };
    }
    const leadSnap = await adminDb.collection('leads').doc(input.leadId).get();
    if (leadSnap.exists) {
      return { leadId: leadSnap.id, targetCollection: 'leads', data: leadSnap.data() };
    }
  }

  if (input.netsuiteId) {
    const compQ = await adminDb
      .collection('companies')
      .where('netsuiteId', '==', input.netsuiteId)
      .limit(1)
      .get();
    if (!compQ.empty) {
      const doc = compQ.docs[0];
      return { leadId: doc.id, targetCollection: 'companies', data: doc.data() };
    }
    const leadQ = await adminDb
      .collection('leads')
      .where('netsuiteId', '==', input.netsuiteId)
      .limit(1)
      .get();
    if (!leadQ.empty) {
      const doc = leadQ.docs[0];
      return { leadId: doc.id, targetCollection: 'leads', data: doc.data() };
    }
  }

  if (input.companyName) {
    const compQ = await adminDb
      .collection('companies')
      .where('companyName', '==', input.companyName)
      .limit(1)
      .get();
    if (!compQ.empty) {
      const doc = compQ.docs[0];
      return { leadId: doc.id, targetCollection: 'companies', data: doc.data() };
    }
  }

  if (input.contactEmail) {
    const compQ = await adminDb
      .collection('companies')
      .where('customerServiceEmail', '==', input.contactEmail)
      .limit(1)
      .get();
    if (!compQ.empty) {
      const doc = compQ.docs[0];
      return { leadId: doc.id, targetCollection: 'companies', data: doc.data() };
    }
  }

  return {};
}

async function appendLeadActivity(leadId: string | undefined, notes: string, author: string) {
  if (!leadId) return;
  try {
    await adminDb.collection('leads').doc(leadId).collection('activity').add({
      type: 'Update',
      date: new Date().toISOString(),
      notes,
      author,
    });
  } catch (err) {
    console.warn('[AccountsEnquiry] Failed to log lead activity:', err);
  }
}

export async function listAccountsEnquiries(): Promise<AccountsEnquiry[]> {
  const snap = await adminDb
    .collection(COLLECTION)
    .orderBy('createdAt', 'desc')
    .limit(500)
    .get();

  return snap.docs.map((doc) => ({
    id: doc.id,
    ...(doc.data() as Omit<AccountsEnquiry, 'id'>),
  }));
}

export async function getAccountsEnquiryById(id: string): Promise<AccountsEnquiry | null> {
  const snap = await adminDb.collection(COLLECTION).doc(id).get();
  if (!snap.exists) return null;
  return {
    id: snap.id,
    ...(snap.data() as Omit<AccountsEnquiry, 'id'>),
  };
}

export interface CreateAccountsEnquiryInput {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
  franchisee?: string;
  contactName?: string;
  contactEmail?: string;
  contactPhone?: string;
  enquiryType: AccountsEnquiryType;
  channel: AccountsEnquiryChannel;
  invoiceNumber?: string;
  summary: string;
  monthlySpend?: number;
  currentFuelSurchargeRate?: number;
  offeredFuelSurchargeRate?: number;
  explicitStraightToSarahReasons?: StraightToSarahReason[];
  assignedCsUserName?: string;
  assignedCsUserEmail?: string;
  loggedBy: string;
  immediateAction?: 'log_only' | 'send_standard' | 'resolved_full_rate' | 'send_offer' | 'escalate_sarah';
}

export async function createAccountsEnquiry(
  input: CreateAccountsEnquiryInput
): Promise<AccountsEnquiry> {
  const resolved = await resolveCustomerRecord({
    leadId: input.leadId,
    netsuiteId: input.netsuiteId,
    companyName: input.companyName,
    contactEmail: input.contactEmail,
  });

  const customerData = resolved.data;
  const primaryContact = Array.isArray(customerData?.contacts) ? customerData?.contacts[0] : undefined;

  const companyName = input.companyName?.trim() || customerData?.companyName || 'Unknown Customer';
  const franchisee =
    input.franchisee?.trim() ||
    customerData?.franchisee ||
    customerData?.franchiseeName ||
    'Unassigned';
  const contactName = input.contactName?.trim() || primaryContact?.name || '';
  const contactEmail =
    input.contactEmail?.trim() ||
    customerData?.customerServiceEmail ||
    primaryContact?.email ||
    '';
  const contactPhone =
    input.contactPhone?.trim() ||
    customerData?.customerPhone ||
    primaryContact?.phone ||
    '';

  const monthlySpend =
    input.monthlySpend !== undefined && input.monthlySpend > 0
      ? Number(input.monthlySpend)
      : parseMonthlySpend(customerData);

  const currentFuelSurchargeRate =
    input.currentFuelSurchargeRate !== undefined && input.currentFuelSurchargeRate > 0
      ? Number(input.currentFuelSurchargeRate)
      : parseFuelSurchargeRate(customerData);

  const offeredFuelSurchargeRate =
    input.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  const sarahEval = evaluateStraightToSarah({
    monthlySpend,
    enquiryType: input.enquiryType,
    explicitReasons: input.explicitStraightToSarahReasons,
  });

  const nowIso = new Date().toISOString();
  let initialStatus: AccountsEnquiryStatus = 'logged_explaining';
  if (sarahEval.isStraightToSarah || input.immediateAction === 'escalate_sarah') {
    initialStatus = 'sarah_cancellation_risk';
  } else if (input.immediateAction === 'resolved_full_rate') {
    initialStatus = 'resolved_full_rate';
  }

  const meta = getStatusMetadata(initialStatus);

  const timeline: AccountsEnquiryTimelineEntry[] = [
    createTimelineEntry(
      `Enquiry logged via ${input.channel.toUpperCase()}`,
      input.loggedBy,
      input.summary
    ),
  ];

  const docPayload: Omit<AccountsEnquiry, 'id'> = {
    ...(resolved.leadId ? { leadId: resolved.leadId } : {}),
    ...(resolved.targetCollection ? { targetCollection: resolved.targetCollection } : {}),
    ...(input.netsuiteId || customerData?.netsuiteId
      ? { netsuiteId: input.netsuiteId || customerData?.netsuiteId }
      : {}),
    companyName,
    franchisee,
    contactName,
    contactEmail,
    contactPhone,
    ...(customerData?.accountManager ? { accountManager: customerData.accountManager } : {}),
    ...(customerData?.accountManagerEmail
      ? { accountManagerEmail: customerData.accountManagerEmail }
      : {}),
    enquiryType: input.enquiryType,
    channel: input.channel,
    ...(input.invoiceNumber ? { invoiceNumber: input.invoiceNumber } : {}),
    summary: input.summary,
    monthlySpend,
    isHighValue500Plus: sarahEval.isHighValue500Plus,
    currentFuelSurchargeRate,
    offeredFuelSurchargeRate,
    discountPercentagePoints: Number(
      Math.max(0, currentFuelSurchargeRate - offeredFuelSurchargeRate).toFixed(1)
    ),
    status: initialStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    straightToSarahReasons: sarahEval.reasons,
    isStraightToSarah: sarahEval.isStraightToSarah,
    sarahFollowUpAttempts: [],
    ...(initialStatus === 'resolved_full_rate' ? { resolvedAt: nowIso } : {}),
    loggedBy: input.loggedBy,
    createdAt: nowIso,
    updatedAt: nowIso,
    timeline,
  };

  const docRef = await adminDb.collection(COLLECTION).add(docPayload);
  let created: AccountsEnquiry = { id: docRef.id, ...docPayload };

  await appendLeadActivity(
    resolved.leadId,
    `Accounts Enquiry logged (${input.channel} / ${input.enquiryType}): ${input.summary}`,
    input.loggedBy
  );

  // Handle immediate workflow actions
  if (sarahEval.isStraightToSarah || input.immediateAction === 'escalate_sarah') {
    created = await escalateEnquiryToSarah(docRef.id, {
      actor: input.loggedBy,
      reasons: sarahEval.reasons,
      notes: input.summary,
      assignedCsUserName: input.assignedCsUserName,
      assignedCsUserEmail: input.assignedCsUserEmail,
    });
  } else if (input.immediateAction === 'send_standard' && contactEmail) {
    created = await sendEnquiryTemplateEmail(docRef.id, {
      template: 'standard_explanation',
      to: contactEmail,
      actor: input.loggedBy,
    });
  } else if (input.immediateAction === 'send_offer' && contactEmail) {
    created = await sendEnquiryTemplateEmail(docRef.id, {
      template: 'offer_22_8',
      to: contactEmail,
      actor: input.loggedBy,
    });
  }

  return created;
}

export async function sendEnquiryTemplateEmail(
  enquiryId: string,
  input: {
    template: 'standard_explanation' | 'offer_22_8' | 'offer_accepted_confirmation';
    to: string;
    cc?: string;
    subject?: string;
    customMessage?: string;
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  if (input.template === 'offer_22_8' && enquiry.offerSentAt) {
    throw new Error('The 22.8% offer can only be sent once in writing.');
  }

  const emailParams = {
    companyName: enquiry.companyName,
    contactName: enquiry.contactName,
    currentRate: enquiry.currentFuelSurchargeRate,
    offeredRate: enquiry.offeredFuelSurchargeRate,
    invoiceNumber: enquiry.invoiceNumber,
    customMessage: input.customMessage,
    senderName: input.actor,
  };

  let html = '';
  if (input.template === 'standard_explanation') {
    html = buildStandardExplanationEmailHtml(emailParams);
  } else if (input.template === 'offer_22_8') {
    html = buildOffer228EmailHtml(emailParams);
  } else {
    html = buildOfferAcceptedConfirmationEmailHtml(emailParams);
  }

  const subject =
    input.subject?.trim() ||
    getDefaultEmailSubject(
      input.template,
      enquiry.companyName,
      enquiry.offeredFuelSurchargeRate
    );

  const sendRes = await sendPhysicalEmail({
    to: input.to,
    cc: input.cc,
    subject,
    html,
    leadId: enquiry.leadId,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    trackingCategory: 'accounts_enquiry',
  });

  if (!sendRes.success) {
    throw new Error(sendRes.error || 'Failed to send email');
  }

  const nowIso = new Date().toISOString();
  const nextStatus: AccountsEnquiryStatus =
    input.template === 'offer_22_8'
      ? 'offer_sent'
      : input.template === 'offer_accepted_confirmation'
      ? 'offer_applied'
      : enquiry.status;

  const meta = getStatusMetadata(nextStatus, enquiry.sarahFollowUpAttempts.length);

  const updates: Partial<AccountsEnquiry> = {
    status: nextStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    updatedAt: nowIso,
    ...(input.template === 'standard_explanation' ? { standardTemplateSentAt: nowIso } : {}),
    ...(input.template === 'offer_22_8' ? { offerSentAt: nowIso } : {}),
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Sent email template: ${input.template}`,
        input.actor,
        `To: ${input.to} | Subject: ${subject}`
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Accounts sent ${input.template} email to ${input.to}`,
    input.actor
  );

  return { ...enquiry, ...updates };
}

export async function acceptEnquiryOffer(
  enquiryId: string,
  input: {
    actor: string;
    method?: 'email_yes' | 'phone' | 'franchisee_honoured';
    notes?: string;
    sendConfirmationToCustomer?: boolean;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();
  const targetRate = enquiry.offeredFuelSurchargeRate || DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  // 1. Update company/lead fuel surcharge rate in Firestore
  if (enquiry.leadId) {
    const col = enquiry.targetCollection || 'companies';
    const ref = adminDb.collection(col).doc(enquiry.leadId);
    const snap = await ref.get();
    if (snap.exists) {
      await ref.update({
        serviceFuelSurcharge: `${targetRate}%`,
        serviceFuelSurchargeValue: targetRate,
        fuelSurchargeUpdatedAt: nowIso,
        fuelSurchargeUpdatedBy: input.actor,
      });
    }

    // Update any matching invoice_templates doc
    const tplSnap = await adminDb
      .collection('invoice_templates')
      .where('companyId', '==', enquiry.leadId)
      .get();
    for (const tplDoc of tplSnap.docs) {
      await tplDoc.ref.update({
        fuelSurchargePercent: targetRate,
        updatedAt: nowIso,
      });
    }
  }

  // 2. Send confirmation email to customer if email exists & requested
  if (input.sendConfirmationToCustomer !== false && enquiry.contactEmail) {
    await sendPhysicalEmail({
      to: enquiry.contactEmail,
      subject: getDefaultEmailSubject(
        'offer_accepted_confirmation',
        enquiry.companyName,
        targetRate
      ),
      html: buildOfferAcceptedConfirmationEmailHtml({
        companyName: enquiry.companyName,
        contactName: enquiry.contactName,
        offeredRate: targetRate,
        senderName: input.actor,
      }),
      leadId: enquiry.leadId,
      customFrom: ACCOUNTS_STAFF_EMAIL,
      trackingCategory: 'accounts_enquiry',
    });
  }

  // 3. Notify relevant staff (Accounts + Account Manager + Sarah if escalated)
  const staffRecipients = new Set<string>([ACCOUNTS_STAFF_EMAIL]);
  if (enquiry.accountManagerEmail) staffRecipients.add(enquiry.accountManagerEmail);
  if (enquiry.sarahFollowUpAttempts.length > 0 || enquiry.owner === 'Sarah') {
    staffRecipients.add(SARAH_EMAIL);
  }

  await sendPhysicalEmail({
    to: Array.from(staffRecipients).join(', '),
    subject: `Rate Updated (${targetRate}%): ${enquiry.companyName}`,
    html: buildStaffRateUpdatedEmailHtml(enquiry, input.actor),
    leadId: enquiry.leadId,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    skipTracking: true,
  });

  const meta = getStatusMetadata('offer_applied');
  const updates: Partial<AccountsEnquiry> = {
    status: 'offer_applied',
    owner: meta.owner,
    colorCode: meta.colorCode,
    offerAcceptedAt: nowIso,
    offerAcceptedMethod: input.method || 'email_yes',
    ...(input.notes ? { offerAcceptedNotes: input.notes } : {}),
    rateUpdatedAt: nowIso,
    staffNotifiedAt: nowIso,
    resolvedAt: nowIso,
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Customer accepted ${targetRate}% offer — rate updated & staff notified`,
        input.actor,
        input.notes
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Fuel surcharge updated to ${targetRate}% after customer acceptance. Staff notified.`,
    input.actor
  );

  return { ...enquiry, ...updates };
}

export async function escalateEnquiryToSarah(
  enquiryId: string,
  input: {
    actor: string;
    reasons?: StraightToSarahReason[];
    notes?: string;
    assignedCsUserName?: string;
    assignedCsUserEmail?: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();
  const cancellationDate = nowIso.split('T')[0];

  const mergedReasons = Array.from(
    new Set([...(enquiry.straightToSarahReasons || []), ...(input.reasons || [])])
  );

  const assignedCsUserName = input.assignedCsUserName?.trim() || 'Sarah Hart';
  const assignedCsUserEmail = input.assignedCsUserEmail?.trim().toLowerCase() || SARAH_EMAIL;

  const isServiceChangeOnly =
    mergedReasons.includes('request_service_change') &&
    !mergedReasons.includes('request_cancellation') &&
    !mergedReasons.includes('cancelling');
  const requestType: 'change_of_service' | 'cancellation' = isServiceChangeOnly
    ? 'change_of_service'
    : 'cancellation';

  // Update company/lead flags if linked
  let originalServices: any[] = [];
  if (enquiry.leadId) {
    const col = enquiry.targetCollection || 'companies';
    const ref = adminDb.collection(col).doc(enquiry.leadId);
    const snap = await ref.get();
    if (snap.exists) {
      originalServices = (snap.data()?.services as any[]) || [];
      if (requestType === 'cancellation') {
        await ref.update({
          bucket: 'customer_success',
          cancellationRequested: true,
          cancellationReason: 'Fuel Surcharge / Invoicing Enquiry',
          cancellationTheme: 'Pricing / Surcharge',
          cancellationNotes: input.notes || enquiry.summary,
          cancellationdate: cancellationDate,
          cancellationCategory: 'Accounts Escalation',
        });
      } else {
        await ref.update({
          bucket: 'customer_success',
          serviceChangeRequested: true,
          lastServiceChangeRequestDate: nowIso,
        });
      }
    }
  }

  // Feed directly into `cs_requests` collection (so it appears on the CS Requests page)
  let csRequestDocId = enquiry.csRequestDocId || '';
  if (!csRequestDocId) {
    const csReqDoc = await adminDb.collection('cs_requests').add({
      source: 'accounts_enquiries',
      requestType,
      leadId: enquiry.leadId || '',
      franchisee: enquiry.franchisee || 'Unassigned',
      prospectPlusId: enquiry.leadId || '',
      netsuiteId: enquiry.netsuiteId || '',
      companyName: enquiry.companyName,
      contactName: enquiry.contactName || '',
      requestedBy: enquiry.contactName || 'Customer',
      capturedBy: input.actor,
      contactEmail: enquiry.contactEmail || '',
      contactPhone: enquiry.contactPhone || '',
      requestedDate: nowIso,
      ...(requestType === 'change_of_service'
        ? {
            serviceChangeCategories: ['Accounts / Fuel Surcharge Enquiry'],
            requestedServices: originalServices,
            effectiveDate: cancellationDate,
          }
        : {
            cancellationTheme: 'Pricing / Fuel Surcharge',
            cancellationWhy: mergedReasons.join(', ') || 'Declined surcharge offer',
            cancellationReason: 'Fuel Surcharge / Invoicing Dispute',
            cancellationDate,
            trueServiceCancellationDate: cancellationDate,
          }),
      attachments: [],
      notes: input.notes || enquiry.summary,
      status: 'Pending',
      originalServices,
      processedBy: input.actor,
      assignedTo: assignedCsUserName,
      assignedToEmail: assignedCsUserEmail,
      collectionName: enquiry.targetCollection || 'companies',
      sourceEnquiryId: enquiryId,
      createdAt: FieldValue.serverTimestamp(),
    });
    csRequestDocId = csReqDoc.id;
  }

  // Mirror into `cancellations` collection if requestType === 'cancellation'
  let cancellationDocId = enquiry.cancellationDocId || '';
  if (requestType === 'cancellation' && !cancellationDocId) {
    if (enquiry.leadId) {
      const existing = await adminDb
        .collection('cancellations')
        .where('leadId', '==', enquiry.leadId)
        .where('status', '==', 'Pending')
        .limit(1)
        .get();
      if (!existing.empty) {
        cancellationDocId = existing.docs[0].id;
      }
    }

    if (!cancellationDocId) {
      const cancelDoc = await adminDb.collection('cancellations').add({
        source: 'accounts_enquiries',
        leadId: enquiry.leadId || '',
        franchisee: enquiry.franchisee || 'Unassigned',
        netsuiteId: enquiry.netsuiteId || '',
        companyName: enquiry.companyName,
        contactName: enquiry.contactName || '',
        requestedBy: enquiry.contactName || 'Customer',
        capturedBy: input.actor,
        contactEmail: enquiry.contactEmail || '',
        contactPhone: enquiry.contactPhone || '',
        requestedDate: nowIso,
        cancellationDate,
        trueServiceCancellationDate: cancellationDate,
        cancellationTheme: 'Pricing / Fuel Surcharge',
        cancellationWhy: mergedReasons.join(', ') || 'Declined surcharge offer',
        cancellationReason: 'Fuel Surcharge / Invoicing Dispute',
        cancellationNotes: input.notes || enquiry.summary,
        processedBy: input.actor,
        status: 'Pending',
        sourceEnquiryId: enquiryId,
        createdAt: FieldValue.serverTimestamp(),
      });
      cancellationDocId = cancelDoc.id;
    }
  }

  // Notify Sarah & Alex via existing CS Request notification email
  try {
    await sendCSRequestNotificationEmail({
      requestType,
      leadId: enquiry.leadId,
      prospectPlusId: enquiry.leadId,
      netsuiteId: enquiry.netsuiteId || '',
      companyName: enquiry.companyName,
      contactName: enquiry.contactName,
      requestedBy: enquiry.contactName || 'Customer',
      capturedBy: input.actor,
      contactEmail: enquiry.contactEmail,
      contactPhone: enquiry.contactPhone,
      ...(requestType === 'change_of_service'
        ? {
            serviceChangeCategories: ['Accounts / Fuel Surcharge Enquiry'],
            requestedServices: originalServices,
            effectiveDate: cancellationDate,
            notes: input.notes || enquiry.summary,
          }
        : {
            cancellationTheme: 'Pricing / Fuel Surcharge',
            cancellationWhy: mergedReasons.join(', ') || 'Escalated from Accounts Enquiries',
            cancellationReason: 'Fuel Surcharge / Invoicing Enquiry',
            cancellationNotes: input.notes || enquiry.summary,
            cancellationDate,
            trueServiceCancellationDate: cancellationDate,
          }),
      processedBy: input.actor,
      subjectPrefix: '[Accounts Escalation]',
    });
  } catch (err) {
    console.error('[AccountsEnquiry] Failed to send Customer Success email:', err);
  }

  const meta = getStatusMetadata('sarah_cancellation_risk');
  const updates: Partial<AccountsEnquiry> = {
    status: 'sarah_cancellation_risk',
    owner: meta.owner,
    colorCode: meta.colorCode,
    straightToSarahReasons: mergedReasons,
    isStraightToSarah: enquiry.isStraightToSarah || mergedReasons.length > 0,
    csRequestDocId,
    assignedCsUserName,
    assignedCsUserEmail,
    ...(cancellationDocId ? { cancellationDocId } : {}),
    cancellationRaisedAt: nowIso,
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        requestType === 'change_of_service'
          ? `Service Change request raised to ${assignedCsUserName}`
          : `Cancellation request raised to ${assignedCsUserName}`,
        input.actor,
        input.notes || `Reasons: ${mergedReasons.join(', ') || 'Declined offer'}`
      ),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  await appendLeadActivity(
    enquiry.leadId,
    `Accounts enquiry escalated to Sarah (Cancellation Risk). Ticket ID: ${cancellationDocId}`,
    input.actor
  );

  return { ...enquiry, ...updates };
}

export async function recordEnquiryFollowUp(
  enquiryId: string,
  input: {
    stage: 'sarah' | 'franchisee';
    method?: 'phone' | 'email';
    outcome: SarahFollowUpOutcome | 'offer_honoured' | 'declined';
    notes?: string;
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();

  if (input.stage === 'franchisee') {
    if (input.outcome === 'offer_honoured') {
      return acceptEnquiryOffer(enquiryId, {
        actor: input.actor,
        method: 'franchisee_honoured',
        notes: input.notes || 'Offer honoured by customer at franchisee service visit',
      });
    }
    return escalateEnquiryToSarah(enquiryId, {
      actor: input.actor,
      notes: input.notes || 'Customer declined offer during franchisee follow-up',
    });
  }

  // Sarah's 3-attempt follow-up tracker
  if (input.outcome === 'accepted') {
    return acceptEnquiryOffer(enquiryId, {
      actor: input.actor,
      method: 'phone',
      notes: input.notes || 'Customer accepted 22.8% offer during Sarah follow-up',
    });
  }

  if (input.outcome === 'declined') {
    return escalateEnquiryToSarah(enquiryId, {
      actor: input.actor,
      notes: input.notes || 'Customer declined offer during Sarah follow-up',
    });
  }

  const nextAttemptNum = Math.min(enquiry.sarahFollowUpAttempts.length + 1, 3) as 1 | 2 | 3;
  const newAttempt: SarahFollowUpAttempt = {
    attemptNumber: nextAttemptNum,
    attemptedAt: nowIso,
    method: input.method || 'phone',
    outcome: input.outcome as SarahFollowUpOutcome,
    ...(input.notes ? { notes: input.notes } : {}),
    loggedBy: input.actor,
  };

  const updatedAttempts = [...enquiry.sarahFollowUpAttempts, newAttempt];
  const moveToFranchisee = updatedAttempts.length >= 3;
  const nextStatus: AccountsEnquiryStatus = moveToFranchisee
    ? 'franchisee_followup'
    : 'sarah_followup';
  const meta = getStatusMetadata(nextStatus, updatedAttempts.length);

  const updates: Partial<AccountsEnquiry> = {
    sarahFollowUpAttempts: updatedAttempts,
    status: nextStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    ...(moveToFranchisee
      ? { franchiseeEscalatedAt: nowIso, franchiseeOutcome: 'pending' }
      : {}),
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(
        `Sarah follow-up attempt ${nextAttemptNum}/3 (${input.outcome})`,
        input.actor,
        input.notes
      ),
      ...(moveToFranchisee
        ? [
            createTimelineEntry(
              '3 attempts reached — escalated to Franchisee (raise at next service)',
              input.actor
            ),
          ]
        : []),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);
  return { ...enquiry, ...updates };
}

export async function updateAccountsEnquiryStatus(
  enquiryId: string,
  input: {
    status: AccountsEnquiryStatus;
    notes?: string;
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = new Date().toISOString();
  const meta = getStatusMetadata(input.status, enquiry.sarahFollowUpAttempts.length);
  const isFinal =
    input.status === 'resolved_full_rate' ||
    input.status === 'offer_applied' ||
    input.status === 'saved' ||
    input.status === 'cancelled';

  const updates: Partial<AccountsEnquiry> = {
    status: input.status,
    owner: meta.owner,
    colorCode: meta.colorCode,
    ...(isFinal ? { resolvedAt: nowIso } : {}),
    updatedAt: nowIso,
    timeline: [
      ...enquiry.timeline,
      createTimelineEntry(`Status updated to ${meta.label}`, input.actor, input.notes),
    ],
  };

  await adminDb.collection(COLLECTION).doc(enquiryId).update(updates);

  // Sync linked cancellation doc if Saved or Cancelled
  if (enquiry.cancellationDocId && (input.status === 'saved' || input.status === 'cancelled')) {
    try {
      await adminDb
        .collection('cancellations')
        .doc(enquiry.cancellationDocId)
        .update({
          status: input.status === 'saved' ? 'Saved' : 'Cancelled',
          updatedAt: FieldValue.serverTimestamp(),
        });
    } catch (err) {
      console.warn('[AccountsEnquiry] Failed to sync cancellation doc status:', err);
    }
  }

  return { ...enquiry, ...updates };
}

export async function getWeeklyEnquiriesReport(
  periodStart?: string,
  periodEnd?: string
) {
  const end = periodEnd ? new Date(periodEnd) : new Date();
  const start = periodStart
    ? new Date(periodStart)
    : new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);

  const enquiries = await listAccountsEnquiries();
  return calculateWeeklyEnquiryMetrics(
    enquiries,
    start.toISOString(),
    end.toISOString()
  );
}

export async function sendWeeklyEnquiriesReportEmail(input: {
  recipients?: string[];
  periodStart?: string;
  periodEnd?: string;
}) {
  const metrics = await getWeeklyEnquiriesReport(input.periodStart, input.periodEnd);
  const startLabel = new Date(metrics.periodStart).toLocaleDateString('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
  });
  const endLabel = new Date(metrics.periodEnd).toLocaleDateString('en-AU', {
    timeZone: 'Australia/Sydney',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const periodLabel = `${startLabel} – ${endLabel}`;

  const to = (
    input.recipients && input.recipients.length > 0
      ? input.recipients
      : [ACCOUNTS_STAFF_EMAIL, SARAH_EMAIL, ALEX_EMAIL]
  ).join(', ');

  const { buildWeeklyEnquiriesReportEmailHtml } = await import('./accounts-enquiry-email');
  const html = buildWeeklyEnquiriesReportEmailHtml(metrics, periodLabel);

  const res = await sendPhysicalEmail({
    to,
    subject: `Weekly Accounts Enquiries Report (${periodLabel})`,
    html,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    skipTracking: true,
  });

  return { ...res, metrics, periodLabel };
}
