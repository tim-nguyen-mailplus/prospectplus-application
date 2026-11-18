import { randomUUID } from 'crypto';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';
import { recordCustomerFuelSurchargeChange } from '@/lib/fuel-surcharge-history-server';
import {
  AccountsEnquiry,
  AccountsEnquiryCallLog,
  AccountsEnquiryChannel,
  AccountsEnquiryEmailLog,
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
  isOpenEnquiry,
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

export interface CustomerContactOption {
  email: string;
  name?: string;
  role?: string;
}

export async function getCustomerContactsForEnquiry(input: {
  leadId?: string;
  netsuiteId?: string;
  companyName?: string;
}): Promise<CustomerContactOption[]> {
  const resolved = await resolveCustomerRecord(input);
  const data = resolved.data;
  if (!data) return [];

  const byEmail = new Map<string, CustomerContactOption>();
  const addContact = (rawEmail: unknown, name?: unknown, role?: unknown) => {
    const email = typeof rawEmail === 'string' ? rawEmail.trim() : '';
    if (!email || !email.includes('@')) return;
    const key = email.toLowerCase();
    if (!byEmail.has(key)) {
      byEmail.set(key, {
        email,
        name: typeof name === 'string' && name.trim() ? name.trim() : undefined,
        role: typeof role === 'string' && role.trim() ? role.trim() : undefined,
      });
    }
  };

  addContact(data.customerServiceEmail, data.contactName, 'Customer Service / Accounts');
  addContact(data.billingEmail, undefined, 'Billing');
  addContact(data.email, undefined, 'Primary');

  if (Array.isArray(data.contacts)) {
    for (const c of data.contacts) {
      addContact(c?.email, c?.name, c?.title || c?.role || 'Contact');
    }
  }

  return Array.from(byEmail.values());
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
  escalationNotes?: string;
  loggedBy: string;
  immediateAction?:
  | 'log_only'
  | 'send_standard'
  | 'resolved_full_rate'
  | 'send_offer'
  | 'apply_new_offer'
  | 'escalate_sarah';
  emailOptions?: {
    sendToCustomer?: boolean;
    template?: 'standard_explanation' | 'offer_22_8' | 'offer_accepted_confirmation';
    to?: string;
    cc?: string;
    subject?: string;
    customMessage?: string;
  };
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
  let initialStatus: AccountsEnquiryStatus =
    input.immediateAction === 'log_only' || !input.immediateAction
      ? 'logged_not_actioned'
      : 'logged_explaining';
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
    currentHandler: input.loggedBy,
    ...(initialStatus === 'resolved_full_rate'
      ? { resolvedAt: nowIso, closedAt: nowIso, closedBy: input.loggedBy }
      : {}),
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
      notes: input.escalationNotes?.trim() || input.summary,
      assignedCsUserName: input.assignedCsUserName,
      assignedCsUserEmail: input.assignedCsUserEmail,
    });
  } else if (input.immediateAction === 'apply_new_offer') {
    const shouldSendCustomerEmail =
      input.emailOptions?.sendToCustomer === true &&
      Boolean(input.emailOptions?.to?.trim());
    created = await acceptEnquiryOffer(docRef.id, {
      actor: input.loggedBy,
      method: input.channel === 'phone' ? 'phone' : 'email_yes',
      notes: input.summary,
      offeredRate: offeredFuelSurchargeRate,
      sendConfirmationToCustomer: shouldSendCustomerEmail,
      customerEmailOptions: shouldSendCustomerEmail ? input.emailOptions : undefined,
    });
  } else if (
    (input.immediateAction === 'send_standard' || input.immediateAction === 'send_offer') &&
    (input.emailOptions?.to?.trim() || contactEmail)
  ) {
    const resolvedTemplate =
      input.emailOptions?.template ||
      (input.immediateAction === 'send_offer' ? 'offer_22_8' : 'standard_explanation');
    created = await sendEnquiryTemplateEmail(docRef.id, {
      template: resolvedTemplate,
      to: input.emailOptions?.to?.trim() || contactEmail,
      cc: input.emailOptions?.cc?.trim() || undefined,
      subject: input.emailOptions?.subject?.trim() || undefined,
      customMessage: input.emailOptions?.customMessage?.trim() || undefined,
      offeredRate: offeredFuelSurchargeRate,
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
    offeredRate?: number;
    acceptButtonLabel?: string;
    declineButtonLabel?: string;
    actor: string;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  if (input.template === 'offer_22_8' && enquiry.offerSentAt) {
    throw new Error('The reduced rate offer can only be sent once in writing.');
  }

  const effectiveOfferedRate =
    input.offeredRate !== undefined && !Number.isNaN(Number(input.offeredRate))
      ? Number(input.offeredRate)
      : enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  const offerResponseToken =
    input.template === 'offer_22_8'
      ? enquiry.offerResponseToken || randomUUID()
      : enquiry.offerResponseToken;

  const appBaseUrl =
    process.env.NEXT_PUBLIC_APP_URL ||
    process.env.NEXT_PUBLIC_BASE_URL ||
    'https://prospectplus.mailplus.com.au';

  const acceptUrl = offerResponseToken
    ? `${appBaseUrl.replace(/\/$/, '')}/surcharge-offer/${offerResponseToken}?decision=accept`
    : undefined;
  const declineUrl = offerResponseToken
    ? `${appBaseUrl.replace(/\/$/, '')}/surcharge-offer/${offerResponseToken}?decision=decline`
    : undefined;

  const emailParams = {
    companyName: enquiry.companyName,
    contactName: enquiry.contactName,
    currentRate: enquiry.currentFuelSurchargeRate,
    offeredRate: effectiveOfferedRate,
    invoiceNumber: enquiry.invoiceNumber,
    customMessage: input.customMessage,
    senderName: input.actor,
    acceptUrl,
    declineUrl,
    acceptButtonLabel: input.acceptButtonLabel,
    declineButtonLabel: input.declineButtonLabel,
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
      effectiveOfferedRate
    );

  const sendRes = await sendPhysicalEmail({
    to: input.to,
    cc: input.cc,
    subject,
    html,
    leadId: enquiry.leadId,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    campaignId: 'fuel_surcharge_templates',
    campaignName: 'Fuel Surcharge Templates',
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

  const templateLabel =
    input.template === 'standard_explanation'
      ? 'Standard Explanation'
      : input.template === 'offer_22_8'
        ? `Reduced Rate Offer (${effectiveOfferedRate}%)`
        : 'Offer Accepted Confirmation';

  const newEmailLog: AccountsEnquiryEmailLog = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    template: input.template,
    templateLabel,
    campaignName: 'Fuel Surcharge Templates',
    to: input.to,
    subject,
    sentAt: nowIso,
    sentBy: input.actor,
  };

  const updates: Partial<AccountsEnquiry> = {
    status: nextStatus,
    owner: meta.owner,
    colorCode: meta.colorCode,
    currentHandler: input.actor,
    offeredFuelSurchargeRate: effectiveOfferedRate,
    discountPercentagePoints: Number(
      Math.max(0, enquiry.currentFuelSurchargeRate - effectiveOfferedRate).toFixed(1)
    ),
    updatedAt: nowIso,
    emailsSent: [...(enquiry.emailsSent || []), newEmailLog],
    ...(input.template === 'standard_explanation' ? { standardTemplateSentAt: nowIso } : {}),
    ...(input.template === 'offer_22_8'
      ? { offerSentAt: nowIso, offerResponseToken }
      : {}),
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
    offeredRate?: number;
    respondedAt?: string;
    sendConfirmationToCustomer?: boolean;
    customerEmailOptions?: {
      template?: 'standard_explanation' | 'offer_22_8' | 'offer_accepted_confirmation';
      to?: string;
      cc?: string;
      subject?: string;
      customMessage?: string;
    };
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = input.respondedAt || new Date().toISOString();
  const targetRate =
    input.offeredRate !== undefined && !Number.isNaN(Number(input.offeredRate))
      ? Number(input.offeredRate)
      : enquiry.offeredFuelSurchargeRate ?? DEFAULT_OFFERED_FUEL_SURCHARGE_RATE;

  // 1. Update company & lead fuel surcharge rate in Firestore (`companies` & `leads`)
  if (enquiry.leadId) {
    const rateUpdatePayload = {
      serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
      serviceFuelSurchargeValue: targetRate,
      fuelSurchargeUpdatedAt: nowIso,
      fuelSurchargeUpdatedBy: input.actor,
      fuelSurchargeOfferDecision: 'accepted',
      fuelSurchargeOfferRespondedAt: nowIso,
    };

    const compRef = adminDb.collection('companies').doc(enquiry.leadId);
    const leadRef = adminDb.collection('leads').doc(enquiry.leadId);
    const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

    await Promise.all([
      compSnap.exists ? compRef.update(rateUpdatePayload) : Promise.resolve(),
      leadSnap.exists ? leadRef.update(rateUpdatePayload) : Promise.resolve(),
    ]);

    if (compSnap.exists) {
      await recordCustomerFuelSurchargeChange({
        companyId: enquiry.leadId,
        serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
        serviceFuelSurchargeValue: targetRate,
        source: 'accounts_enquiry',
        reason: `Accounts enquiry ${enquiryId} (${input.method || 'accepted'})`,
        updatedBy: input.actor,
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

    // Sync updated fuel surcharge to NetSuite (Script 1900)
    const customerRecord = compSnap.exists ? compSnap.data() : leadSnap.exists ? leadSnap.data() : undefined;
    try {
      await sendCompanyCustomerUpdateToNetSuite({
        internalId: customerRecord?.netsuiteId || enquiry.netsuiteId || enquiry.leadId,
        companyName: customerRecord?.companyName || enquiry.companyName,
        email: customerRecord?.customerServiceEmail || enquiry.contactEmail || '',
        serviceEmail: customerRecord?.customerServiceEmail || enquiry.contactEmail || '',
        accountsEmail: customerRecord?.customerEmail || '',
        phone: customerRecord?.customerPhone || enquiry.contactPhone || '',
        accountsPhone: customerRecord?.accountsPhone || '',
        website: customerRecord?.websiteUrl || '',
        industry: customerRecord?.industryCategory || '',
        franchiseeId: customerRecord?.franchisee_id || customerRecord?.franchiseeId || '',
        prospectPlusId: enquiry.leadId,
        abn: customerRecord?.abn || '',
        serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
        serviceFuelSurchargeValue: targetRate,
        userEmail: input.actor?.includes('@') ? input.actor : undefined,
      });
    } catch (nsErr) {
      console.warn('[AccountsEnquiry] Failed to sync fuel surcharge update to NetSuite 1900:', nsErr);
    }
  }

  const newEmailLogs: AccountsEnquiryEmailLog[] = [];

  // 2. Send confirmation email to customer if email exists & requested
  const customerTo = input.customerEmailOptions?.to?.trim() || enquiry.contactEmail;
  if (input.sendConfirmationToCustomer !== false && customerTo) {
    const customerTemplate =
      input.customerEmailOptions?.template || 'offer_accepted_confirmation';
    const confirmSubject =
      input.customerEmailOptions?.subject?.trim() ||
      getDefaultEmailSubject(
        customerTemplate,
        enquiry.companyName,
        targetRate
      );
    const emailParams = {
      companyName: enquiry.companyName,
      contactName: enquiry.contactName,
      currentRate: enquiry.currentFuelSurchargeRate,
      offeredRate: targetRate,
      invoiceNumber: enquiry.invoiceNumber,
      customMessage: input.customerEmailOptions?.customMessage?.trim(),
      senderName: input.actor,
    };
    const confirmHtml =
      customerTemplate === 'standard_explanation'
        ? buildStandardExplanationEmailHtml(emailParams)
        : customerTemplate === 'offer_22_8'
          ? buildOffer228EmailHtml(emailParams)
          : buildOfferAcceptedConfirmationEmailHtml(emailParams);

    await sendPhysicalEmail({
      to: customerTo,
      cc: input.customerEmailOptions?.cc?.trim() || undefined,
      subject: confirmSubject,
      html: confirmHtml,
      leadId: enquiry.leadId,
      customFrom: ACCOUNTS_STAFF_EMAIL,
      campaignId: 'fuel_surcharge_templates',
      campaignName: 'Fuel Surcharge Templates',
      trackingCategory: 'accounts_enquiry',
    });
    newEmailLogs.push({
      id: `${Date.now()}-confirm`,
      template: customerTemplate,
      templateLabel:
        customerTemplate === 'standard_explanation'
          ? 'Standard Explanation'
          : customerTemplate === 'offer_22_8'
            ? `Reduced Rate Offer (${targetRate}%)`
            : 'Offer Accepted Confirmation',
      campaignName: 'Fuel Surcharge Templates',
      to: customerTo,
      subject: confirmSubject,
      sentAt: nowIso,
      sentBy: input.actor,
    });
  }

  // 3. Notify relevant staff (Accounts + Account Manager + Sarah if escalated)
  const staffRecipients = new Set<string>([ACCOUNTS_STAFF_EMAIL]);
  if (enquiry.accountManagerEmail) staffRecipients.add(enquiry.accountManagerEmail);
  if (enquiry.sarahFollowUpAttempts.length > 0 || enquiry.owner === 'Sarah') {
    staffRecipients.add(SARAH_EMAIL);
  }

  const updatedEnquiryForEmail: AccountsEnquiry = {
    ...enquiry,
    offeredFuelSurchargeRate: targetRate,
    discountPercentagePoints: Number(
      Math.max(0, enquiry.currentFuelSurchargeRate - targetRate).toFixed(1)
    ),
  };

  const staffSubject = `Rate Updated (${targetRate}%): ${enquiry.companyName}`;
  const staffTo = Array.from(staffRecipients).join(', ');
  await sendPhysicalEmail({
    to: staffTo,
    subject: staffSubject,
    html: buildStaffRateUpdatedEmailHtml(updatedEnquiryForEmail, input.actor),
    leadId: enquiry.leadId,
    customFrom: ACCOUNTS_STAFF_EMAIL,
    skipTracking: true,
  });
  newEmailLogs.push({
    id: `${Date.now()}-staff`,
    template: 'staff_rate_updated',
    templateLabel: 'Staff Rate Updated Notification',
    to: staffTo,
    subject: staffSubject,
    sentAt: nowIso,
    sentBy: input.actor,
  });

  const meta = getStatusMetadata('offer_applied');
  const updates: Partial<AccountsEnquiry> = {
    status: 'offer_applied',
    owner: meta.owner,
    colorCode: meta.colorCode,
    currentHandler: input.actor,
    closedBy: input.actor,
    closedAt: nowIso,
    offeredFuelSurchargeRate: targetRate,
    discountPercentagePoints: updatedEnquiryForEmail.discountPercentagePoints,
    offerDecision: 'accepted',
    offerRespondedAt: nowIso,
    offerAcceptedAt: nowIso,
    offerAcceptedMethod: input.method || 'email_yes',
    ...(input.notes ? { offerAcceptedNotes: input.notes } : {}),
    rateUpdatedAt: nowIso,
    staffNotifiedAt: nowIso,
    resolvedAt: nowIso,
    updatedAt: nowIso,
    emailsSent: [...(enquiry.emailsSent || []), ...newEmailLogs],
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
    respondedAt?: string;
    isDeclinedOffer?: boolean;
  }
): Promise<AccountsEnquiry> {
  const enquiry = await getAccountsEnquiryById(enquiryId);
  if (!enquiry) throw new Error('Enquiry not found');

  const nowIso = input.respondedAt || new Date().toISOString();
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
          ...(input.isDeclinedOffer
            ? {
              fuelSurchargeOfferDecision: 'declined',
              fuelSurchargeOfferRespondedAt: nowIso,
            }
            : {}),
        });
      } else {
        await ref.update({
          bucket: 'customer_success',
          serviceChangeRequested: true,
          lastServiceChangeRequestDate: nowIso,
          ...(input.isDeclinedOffer
            ? {
              fuelSurchargeOfferDecision: 'declined',
              fuelSurchargeOfferRespondedAt: nowIso,
            }
            : {}),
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
      to: assignedCsUserEmail,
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
    currentHandler: assignedCsUserName,
    ...(input.isDeclinedOffer
      ? {
        offerDecision: 'declined' as const,
        offerRespondedAt: nowIso,
        offerDeclinedAt: nowIso,
      }
      : {}),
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
    currentHandler: input.actor,
    ...(isFinal ? { resolvedAt: nowIso, closedAt: nowIso, closedBy: input.actor } : {}),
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

/**
 * Syncs Customer Success outcomes (Cancellation, Saved, or Service Change)
 * back to any matching open Accounts Enquiry so reporting stays accurate.
 */
export async function syncCsOutcomeToAccountsEnquiry(input: {
  leadId?: string;
  csRequestDocId?: string;
  cancellationDocId?: string;
  outcome: 'cancelled' | 'saved' | 'service_change';
  actor: string;
  notes?: string;
  previousMrr?: number;
  newMrr?: number;
  serviceChangeSummary?: string;
}) {
  try {
    const matchedDocs = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

    if (input.csRequestDocId) {
      const snap = await adminDb
        .collection(COLLECTION)
        .where('csRequestDocId', '==', input.csRequestDocId)
        .get();
      snap.docs.forEach((d) => matchedDocs.set(d.id, d));
    }

    if (input.cancellationDocId) {
      const snap = await adminDb
        .collection(COLLECTION)
        .where('cancellationDocId', '==', input.cancellationDocId)
        .get();
      snap.docs.forEach((d) => matchedDocs.set(d.id, d));
    }

    if (matchedDocs.size === 0 && input.leadId) {
      const snap = await adminDb
        .collection(COLLECTION)
        .where('leadId', '==', input.leadId)
        .get();
      snap.docs.forEach((d) => matchedDocs.set(d.id, d));
    }

    const nowIso = new Date().toISOString();

    for (const docSnap of matchedDocs.values()) {
      const enquiry = {
        id: docSnap.id,
        ...(docSnap.data() as Omit<AccountsEnquiry, 'id'>),
      };
      if (!isOpenEnquiry(enquiry)) continue;

      let nextStatus: AccountsEnquiryStatus = 'saved';
      if (input.outcome === 'cancelled') {
        nextStatus = 'cancelled';
      } else if (input.outcome === 'service_change') {
        const wasCancellationRisk =
          enquiry.straightToSarahReasons?.includes('request_cancellation') ||
          enquiry.straightToSarahReasons?.includes('cancelling') ||
          Boolean(enquiry.cancellationDocId);
        nextStatus = wasCancellationRisk
          ? 'saved_service_change'
          : 'service_change_completed';
      } else {
        nextStatus = 'saved';
      }

      const meta = getStatusMetadata(nextStatus, enquiry.sarahFollowUpAttempts?.length || 0);
      const summaryText =
        input.serviceChangeSummary ||
        (input.previousMrr !== undefined && input.newMrr !== undefined
          ? `MRR $${input.previousMrr.toFixed(2)} -> $${input.newMrr.toFixed(2)}`
          : undefined);

      await docSnap.ref.update({
        status: nextStatus,
        owner: meta.owner,
        colorCode: meta.colorCode,
        currentHandler: input.actor,
        closedBy: input.actor,
        closedAt: nowIso,
        resolvedAt: nowIso,
        updatedAt: nowIso,
        ...(input.outcome === 'service_change'
          ? {
            serviceChangeDetails: {
              ...(input.previousMrr !== undefined ? { previousMrr: input.previousMrr } : {}),
              ...(input.newMrr !== undefined ? { newMrr: input.newMrr } : {}),
              ...(summaryText ? { summary: summaryText } : {}),
            },
          }
          : {}),
        timeline: [
          ...(enquiry.timeline || []),
          createTimelineEntry(
            `Customer Success outcome synced: ${meta.label}`,
            input.actor,
            input.notes || summaryText
          ),
        ],
      });
    }
  } catch (err) {
    console.warn('[AccountsEnquiry] Failed to sync CS outcome:', err);
  }
}

export async function getWeeklyEnquiriesReport(
  periodStart?: string,
  periodEnd?: string
) {
  const end = periodEnd ? new Date(periodEnd) : new Date();
  const start = periodStart
    ? new Date(periodStart)
    : new Date(end.getTime() - 7 * 24 * 60 * 60 * 1000);

  const startIso = start.toISOString();
  const endIso = end.toISOString();
  const startMs = start.getTime();
  const endMs = end.getTime();

  const [enquiries, fsDeliveriesSnap, usersSnap] = await Promise.all([
    listAccountsEnquiries(),
    adminDb
      .collection('campaign_deliveries')
      .where('campaignName', '==', 'Fuel Surcharge Templates')
      .get()
      .catch(() => null),
    adminDb
      .collection('users')
      .get()
      .catch(() => null),
  ]);

  const metrics = calculateWeeklyEnquiryMetrics(enquiries, startIso, endIso);

  // Build lookup of Finance role + Sarah users
  const financeOrSarahIdentities = new Map<string, { name: string; roleLabel: string }>();
  financeOrSarahIdentities.set('sarah.hart@mailplus.com.au', {
    name: 'Sarah Hart',
    roleLabel: 'Sarah (CS)',
  });
  financeOrSarahIdentities.set('sarah hart', {
    name: 'Sarah Hart',
    roleLabel: 'Sarah (CS)',
  });

  if (usersSnap) {
    usersSnap.docs.forEach((doc) => {
      const u = doc.data() || {};
      const role = String(u.role || '').toLowerCase().trim();
      const activeRole = String(u.activeRole || '').toLowerCase().trim();
      const roles: string[] = Array.isArray(u.roles)
        ? u.roles.map((r: any) => String(r).toLowerCase().trim())
        : [];
      const email = String(u.email || '').toLowerCase().trim();
      const displayName = String(u.displayName || u.name || email).trim();

      const isFinance =
        role === 'finance' ||
        role === 'finance manager' ||
        role === 'finanace manager' ||
        activeRole === 'finance' ||
        activeRole === 'finance manager' ||
        activeRole === 'finanace manager' ||
        roles.some((r) => r === 'finance' || r === 'finance manager' || r === 'finanace manager');

      const isSarah =
        email === 'sarah.hart@mailplus.com.au' ||
        displayName.toLowerCase() === 'sarah hart';

      if (isFinance || isSarah) {
        const info = {
          name: displayName || email,
          roleLabel: isSarah ? 'Sarah (CS)' : 'Finance',
        };
        if (email) financeOrSarahIdentities.set(email, info);
        if (displayName) financeOrSarahIdentities.set(displayName.toLowerCase(), info);
        financeOrSarahIdentities.set(doc.id.toLowerCase(), info);
      }
    });
  }

  // Index "Fuel Surcharge Templates" campaign_deliveries by leadId & email
  const fsDeliveriesByLeadId = new Map<string, AccountsEnquiryEmailLog[]>();
  const fsDeliveriesByEmail = new Map<string, AccountsEnquiryEmailLog[]>();

  if (fsDeliveriesSnap) {
    fsDeliveriesSnap.docs.forEach((doc) => {
      const d = doc.data() || {};
      const sentAt = String(d.sentAt || '');
      const sentMs = new Date(sentAt).getTime();
      if (Number.isNaN(sentMs) || sentMs < startMs || sentMs > endMs) return;

      const logItem: AccountsEnquiryEmailLog = {
        id: doc.id,
        template: 'standard_explanation',
        templateLabel: String(d.subject || 'Fuel Surcharge Template'),
        campaignName: 'Fuel Surcharge Templates',
        to: String(d.leadEmail || ''),
        subject: String(d.subject || ''),
        sentAt,
        sentBy: String(d.customFrom || 'Accounts'),
      };

      if (d.leadId) {
        const list = fsDeliveriesByLeadId.get(String(d.leadId)) || [];
        list.push(logItem);
        fsDeliveriesByLeadId.set(String(d.leadId), list);
      }
      if (d.leadEmail) {
        const key = String(d.leadEmail).toLowerCase().trim();
        const list = fsDeliveriesByEmail.get(key) || [];
        list.push(logItem);
        fsDeliveriesByEmail.set(key, list);
      }
    });
  }

  const enquiryById = new Map(enquiries.map((e) => [e.id, e]));
  let totalEmailsSent = 0;
  let totalCallsMade = 0;

  await Promise.all(
    metrics.enquiryRows.map(async (row) => {
      const rawEnq = enquiryById.get(row.id);
      if (!rawEnq) return;

      const createdMs = new Date(rawEnq.createdAt).getTime();
      const closedTs = !isOpenEnquiry(rawEnq)
        ? rawEnq.closedAt || rawEnq.resolvedAt
        : undefined;
      const closedMs = closedTs ? new Date(closedTs).getTime() : NaN;

      const activeStartMs = Number.isNaN(createdMs) ? startMs : Math.max(startMs, createdMs);
      const activeEndMs = !Number.isNaN(closedMs) ? Math.min(endMs, closedMs) : endMs;

      // Filter already-logged emailsSent to the active enquiry window [activeStartMs, activeEndMs]
      row.emailsSent = row.emailsSent.filter((em) => {
        const ms = new Date(em.sentAt).getTime();
        return !Number.isNaN(ms) && ms >= activeStartMs && ms <= activeEndMs;
      });

      // 1. Merge Fuel Surcharge Templates campaign deliveries within the active window
      const seenEmailKeys = new Set(
        row.emailsSent.map((em) => `${em.subject}|${em.sentAt.slice(0, 16)}`)
      );
      const extraDeliveries = [
        ...(rawEnq.leadId ? fsDeliveriesByLeadId.get(rawEnq.leadId) || [] : []),
        ...(rawEnq.contactEmail
          ? fsDeliveriesByEmail.get(rawEnq.contactEmail.toLowerCase().trim()) || []
          : []),
      ];
      for (const del of extraDeliveries) {
        const delMs = new Date(del.sentAt).getTime();
        if (Number.isNaN(delMs) || delMs < activeStartMs || delMs > activeEndMs) continue;
        const key = `${del.subject}|${del.sentAt.slice(0, 16)}`;
        if (!seenEmailKeys.has(key)) {
          seenEmailKeys.add(key);
          row.emailsSent.push(del);
        }
      }
      row.emailsSentCount = row.emailsSent.length;
      totalEmailsSent += row.emailsSentCount;

      // 2. Collect calls made by Finance role or Sarah within the active window
      const calls: AccountsEnquiryCallLog[] = [];
      const seenCallIds = new Set<string>();

      // From Sarah's follow-up attempts (phone)
      for (const att of rawEnq.sarahFollowUpAttempts || []) {
        if (att.method !== 'phone') continue;
        const attMs = new Date(att.attemptedAt).getTime();
        if (Number.isNaN(attMs) || attMs < activeStartMs || attMs > activeEndMs) continue;
        const callerKey = String(att.loggedBy || '').toLowerCase().trim();
        const matchedUser =
          financeOrSarahIdentities.get(callerKey) ||
          (callerKey.includes('sarah') ? { name: 'Sarah Hart', roleLabel: 'Sarah (CS)' } : null);
        if (!matchedUser) continue;

        const cid = `followup-${att.attemptNumber}-${att.attemptedAt}`;
        if (!seenCallIds.has(cid)) {
          seenCallIds.add(cid);
          calls.push({
            id: cid,
            callerName: matchedUser.name,
            callerRole: matchedUser.roleLabel,
            calledAt: att.attemptedAt,
            notes: att.notes || att.outcome,
            source: 'followup',
          });
        }
      }

      // From lead/company activity Call logs
      if (rawEnq?.leadId) {
        const [leadActSnap, compActSnap] = await Promise.all([
          adminDb
            .collection('leads')
            .doc(rawEnq.leadId)
            .collection('activity')
            .get()
            .catch(() => null),
          adminDb
            .collection('companies')
            .doc(rawEnq.leadId)
            .collection('activity')
            .get()
            .catch(() => null),
        ]);

        const actDocs = [
          ...(leadActSnap ? leadActSnap.docs : []),
          ...(compActSnap ? compActSnap.docs : []),
        ];

        for (const actDoc of actDocs) {
          const act = actDoc.data() || {};
          const isCall =
            act.type === 'Call' ||
            Boolean(act.aircallCallId) ||
            Boolean(act.dialpadCallId);
          if (!isCall) continue;

          const callDateStr = String(act.date || act.createdAt || '');
          const callMs = new Date(callDateStr).getTime();
          if (Number.isNaN(callMs) || callMs < activeStartMs || callMs > activeEndMs) continue;

          const authorKey = String(act.author || act.userEmail || act.userId || '')
            .toLowerCase()
            .trim();
          const matchedUser =
            financeOrSarahIdentities.get(authorKey) ||
            (authorKey.includes('sarah') ? { name: 'Sarah Hart', roleLabel: 'Sarah (CS)' } : null);
          if (!matchedUser) continue;

          if (!seenCallIds.has(actDoc.id)) {
            seenCallIds.add(actDoc.id);
            calls.push({
              id: actDoc.id,
              callerName: matchedUser.name,
              callerRole: matchedUser.roleLabel,
              calledAt: callDateStr,
              notes: act.notes ? String(act.notes).slice(0, 80) : undefined,
              source: 'activity',
            });
          }
        }
      }

      row.callsMade = calls;
      row.callsMadeCount = calls.length;
      totalCallsMade += calls.length;
    })
  );

  metrics.totalEmailsSent = totalEmailsSent;
  metrics.totalCallsMade = totalCallsMade;

  return metrics;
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
