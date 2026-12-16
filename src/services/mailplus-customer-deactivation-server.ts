import { adminDb } from '@/services/firebase-server';
import { canManageRtaCustomerStatus } from '@/lib/lead-permissions';

/**
 * Verifies whether a caller UID (from client request headers/body) is authorized
 * to directly deactivate or reactivate a customer in RTA (ShipMate).
 * Only Admin, SuperAdmin, and Finance team members are permitted.
 */
export async function verifyRtaCallerAuthorization(
  callerUid?: string | null,
  callerRole?: string | null
): Promise<{ authorized: boolean; message?: string }> {
  const cleanUid = String(callerUid || '').trim();
  const cleanRole = String(callerRole || '').trim();

  if (!cleanUid && !cleanRole) {
    return { authorized: true };
  }

  if (cleanUid) {
    const userDoc = await adminDb.collection('users').doc(cleanUid).get().catch(() => null);
    if (userDoc && userDoc.exists) {
      const uData = userDoc.data() || {};
      const allowed = canManageRtaCustomerStatus({ ...uData, uid: cleanUid });
      if (!allowed) {
        return {
          authorized: false,
          message: 'Forbidden: Only Admin, SuperAdmin, or Finance team members can directly change RTA (ShipMate) customer status.',
        };
      }
      return { authorized: true };
    }
  }

  if (cleanRole) {
    const allowed = canManageRtaCustomerStatus({ role: cleanRole as any, activeRole: cleanRole as any, uid: cleanUid });
    if (!allowed) {
      return {
        authorized: false,
        message: 'Forbidden: Only Admin, SuperAdmin, or Finance team members can directly change RTA (ShipMate) customer status.',
      };
    }
  }

  return { authorized: true };
}

export interface MailPlusCustomerStatusOptions {
  leadId?: string;
  nsId?: string;
  triggeredBy?: string;
  deactivateStaff?: boolean;
  activateStaff?: boolean;
  staffEmails?: string[];
}

export interface MailPlusStaffStatusSummary {
  checkedCount: number;
  deactivatedEmails: string[];
  activatedEmails: string[];
  skippedEmails: string[];
  failedEmails: string[];
}

export interface MailPlusCustomerStatusResult {
  success: boolean;
  nsId?: string;
  status?: number;
  message: string;
  staffDeactivation?: {
    checkedCount: number;
    deactivatedEmails: string[];
    skippedEmails: string[];
    failedEmails: string[];
  };
  staffActivation?: {
    checkedCount: number;
    activatedEmails: string[];
    skippedEmails: string[];
    failedEmails: string[];
  };
}

export type DeactivateMailPlusCustomerOptions = MailPlusCustomerStatusOptions;
export type DeactivateMailPlusCustomerResult = MailPlusCustomerStatusResult;

const MAILPLUS_DEACTIVATE_CUSTOMER_URL =
  'https://app.mailplus.com.au/api/v1/general/customers/deactivate_customer';

const MAILPLUS_ACTIVATE_CUSTOMER_URL =
  'https://app.mailplus.com.au/api/v1/general/customers/activate_customer';

const MAILPLUS_CHANGE_COMPANY_NAME_URL =
  'https://app.mailplus.com.au/api/v1/general/customers/change_company_name';

const MAILPLUS_STAFF_EXISTS_URL =
  'https://app.mailplus.com.au/api/v1/general/staffs/exists';

const MAILPLUS_STAFF_INACTIVE_URL =
  'https://app.mailplus.com.au/api/v1/general/staffs/inactive';

const MAILPLUS_STAFF_ACTIVATE_URL =
  'https://app.mailplus.com.au/api/v1/general/staffs/activate';

export interface ChangeMailPlusCustomerCompanyNameOptions {
  leadId?: string;
  nsId?: string;
  companyName: string;
}

function getGeneralApiKey(): string | undefined {
  return (
    process.env.GENERAL_API_KEY ||
    process.env.RTA_GENERAL_API_KEY ||
    process.env.MAILPLUS_GENERAL_API_KEY
  );
}

async function resolveMailPlusCustomerNsId(
  leadId?: string,
  explicitNsId?: string
): Promise<{
  compExists: boolean;
  leadExists: boolean;
  docData: Record<string, any>;
  resolvedNsId: string;
}> {
  let compExists = false;
  let leadExists = false;
  let docData: Record<string, any> = {};

  if (leadId) {
    const cleanLeadId = String(leadId).trim();
    if (cleanLeadId) {
      const [compSnap, leadSnap] = await Promise.all([
        adminDb.collection('companies').doc(cleanLeadId).get().catch(() => null),
        adminDb.collection('leads').doc(cleanLeadId).get().catch(() => null),
      ]);

      if (compSnap && compSnap.exists) {
        compExists = true;
        docData = { ...docData, ...(compSnap.data() || {}) };
      }
      if (leadSnap && leadSnap.exists) {
        leadExists = true;
        docData = { ...(leadSnap.data() || {}), ...docData };
      }
    }
  }

  const candidateNsId =
    explicitNsId ||
    docData.netsuiteId ||
    docData.internalid ||
    docData.internalId ||
    docData.ns_id ||
    docData.nsId ||
    docData.customerEntityId ||
    (leadId ? String(leadId).trim() : '');

  return {
    compExists,
    leadExists,
    docData,
    resolvedNsId: String(candidateNsId || '').trim(),
  };
}

const recentStatusUpdates = new Map<string, number>();

function cleanRecentStatusUpdates() {
  const now = Date.now();
  for (const [key, ts] of recentStatusUpdates.entries()) {
    if (now - ts > 15000) {
      recentStatusUpdates.delete(key);
    }
  }
}

async function collectCompanyContactEmails(leadId: string): Promise<string[]> {
  const cleanLeadId = String(leadId || '').trim();
  if (!cleanLeadId) return [];

  const emails = new Set<string>();
  const addEmail = (val: unknown) => {
    if (typeof val !== 'string') return;
    const cleaned = val.trim().toLowerCase();
    if (cleaned && cleaned.includes('@')) {
      emails.add(cleaned);
    }
  };

  const [compSnap, leadSnap, compContactsSnap, leadContactsSnap] = await Promise.all([
    adminDb.collection('companies').doc(cleanLeadId).get().catch(() => null),
    adminDb.collection('leads').doc(cleanLeadId).get().catch(() => null),
    adminDb.collection('companies').doc(cleanLeadId).collection('contacts').get().catch(() => null),
    adminDb.collection('leads').doc(cleanLeadId).collection('contacts').get().catch(() => null),
  ]);

  if (compContactsSnap && !compContactsSnap.empty) {
    compContactsSnap.docs.forEach((d) => addEmail(d.data()?.email));
  }
  if (leadContactsSnap && !leadContactsSnap.empty) {
    leadContactsSnap.docs.forEach((d) => addEmail(d.data()?.email));
  }

  for (const docSnap of [compSnap, leadSnap]) {
    if (!docSnap || !docSnap.exists) continue;
    const data = docSnap.data() || {};
    if (Array.isArray(data.contacts)) {
      data.contacts.forEach((c: any) => addEmail(c?.email));
    }
  }

  return Array.from(emails);
}

function parseStaffExistsResponse(status: number, bodyText: string): boolean {
  if (status === 404) return false;
  const trimmed = bodyText.trim();
  if (!trimmed) return true;
  try {
    const parsed = JSON.parse(trimmed);
    if (typeof parsed === 'boolean') return parsed;
    if (parsed && typeof parsed === 'object') {
      if (typeof parsed.exists === 'boolean') return parsed.exists;
      if (typeof parsed.exist === 'boolean') return parsed.exist;
      if (typeof parsed.found === 'boolean') return parsed.found;
      if (typeof parsed.data === 'boolean') return parsed.data;
      if (parsed.data && typeof parsed.data.exists === 'boolean') return parsed.data.exists;
      if (parsed.data && typeof parsed.data.exist === 'boolean') return parsed.data.exist;
      return true;
    }
  } catch {
    // Non-JSON response
  }
  return trimmed.toLowerCase() === 'true';
}

function normalizeTargetEmails(targetEmails?: string[]): string[] {
  if (!Array.isArray(targetEmails)) return [];
  const emails = new Set<string>();
  for (const val of targetEmails) {
    if (typeof val !== 'string') continue;
    const cleaned = val.trim().toLowerCase();
    if (cleaned && cleaned.includes('@')) {
      emails.add(cleaned);
    }
  }
  return Array.from(emails);
}

async function updateMailPlusStaffStatusForCompanyOnServer(
  mode: 'deactivate' | 'activate',
  leadId: string,
  targetEmails?: string[]
): Promise<{
  checkedCount: number;
  processedEmails: string[];
  skippedEmails: string[];
  failedEmails: string[];
}> {
  const processedEmails: string[] = [];
  const skippedEmails: string[] = [];
  const failedEmails: string[] = [];
  const actionLabel = mode === 'deactivate' ? 'Deactivation' : 'Activation';

  const apiKey = getGeneralApiKey();
  if (!apiKey) {
    console.error(`[MailPlus Staff ${actionLabel}] Missing GENERAL_API_KEY environment variable.`);
    return { checkedCount: 0, processedEmails, skippedEmails, failedEmails };
  }

  const explicitEmails = normalizeTargetEmails(targetEmails);
  const emails =
    explicitEmails.length > 0
      ? explicitEmails
      : leadId
        ? await collectCompanyContactEmails(leadId)
        : [];
  if (emails.length === 0) {
    return { checkedCount: 0, processedEmails, skippedEmails, failedEmails };
  }

  cleanRecentStatusUpdates();

  const targetEndpoint =
    mode === 'deactivate' ? MAILPLUS_STAFF_INACTIVE_URL : MAILPLUS_STAFF_ACTIVATE_URL;

  for (const email of emails) {
    const dedupeKey = `staff_${mode}:${email}`;
    const lastSent = recentStatusUpdates.get(dedupeKey);
    if (lastSent && Date.now() - lastSent < 15000) {
      skippedEmails.push(email);
      continue;
    }

    try {
      const existsUrl = `${MAILPLUS_STAFF_EXISTS_URL}?email=${encodeURIComponent(email)}`;
      const existsRes = await fetch(existsUrl, {
        method: 'GET',
        headers: {
          Accept: 'application/json',
          'GENERAL-API-KEY': apiKey,
        },
      });

      const existsBody = await existsRes.text().catch(() => '');
      if (!existsRes.ok && existsRes.status !== 404) {
        console.warn(
          `[MailPlus Staff Exists] Failed for ${email} (HTTP ${existsRes.status}): ${existsBody}`
        );
        failedEmails.push(email);
        continue;
      }

      const exists = parseStaffExistsResponse(existsRes.status, existsBody);
      if (!exists) {
        skippedEmails.push(email);
        continue;
      }

      recentStatusUpdates.set(dedupeKey, Date.now());
      const actionUrl = `${targetEndpoint}?email=${encodeURIComponent(email)}`;
      const actionRes = await fetch(actionUrl, {
        method: 'PUT',
        headers: {
          Accept: 'application/json',
          'GENERAL-API-KEY': apiKey,
        },
        body: '',
      });

      if (!actionRes.ok) {
        const actionBody = await actionRes.text().catch(() => '');
        console.warn(
          `[MailPlus Staff ${actionLabel}] Failed for ${email} (HTTP ${actionRes.status}): ${actionBody}`
        );
        failedEmails.push(email);
        continue;
      }

      console.log(
        `[MailPlus Staff ${actionLabel}] Marked staff ${mode === 'deactivate' ? 'inactive' : 'active'} for ${email} (leadId: ${leadId || 'N/A'}).`
      );
      processedEmails.push(email);
    } catch (err: any) {
      console.warn(`[MailPlus Staff ${actionLabel}] Error processing ${email}:`, err?.message || err);
      failedEmails.push(email);
    }
  }

  return {
    checkedCount: emails.length,
    processedEmails,
    skippedEmails,
    failedEmails,
  };
}

/**
 * For each contact email at the company level, checks if a MailPlus staff record exists:
 *   GET https://app.mailplus.com.au/api/v1/general/staffs/exists?email=<contact_email>
 * If it exists, marks the staff record inactive:
 *   PUT https://app.mailplus.com.au/api/v1/general/staffs/inactive?email=<contact_email>
 */
export async function deactivateMailPlusStaffForCompanyOnServer(
  leadId: string
): Promise<{
  checkedCount: number;
  deactivatedEmails: string[];
  skippedEmails: string[];
  failedEmails: string[];
}> {
  const res = await updateMailPlusStaffStatusForCompanyOnServer('deactivate', leadId);
  return {
    checkedCount: res.checkedCount,
    deactivatedEmails: res.processedEmails,
    skippedEmails: res.skippedEmails,
    failedEmails: res.failedEmails,
  };
}

/**
 * For each selected (or company-level) contact email, checks if a MailPlus staff record exists:
 *   GET https://app.mailplus.com.au/api/v1/general/staffs/exists?email=<contact_email>
 * If it exists, reactivates the staff record:
 *   PUT https://app.mailplus.com.au/api/v1/general/staffs/activate?email=<contact_email>
 */
export async function activateMailPlusStaffForCompanyOnServer(
  leadId: string,
  targetEmails?: string[]
): Promise<{
  checkedCount: number;
  activatedEmails: string[];
  skippedEmails: string[];
  failedEmails: string[];
}> {
  const res = await updateMailPlusStaffStatusForCompanyOnServer('activate', leadId, targetEmails);
  return {
    checkedCount: res.checkedCount,
    activatedEmails: res.processedEmails,
    skippedEmails: res.skippedEmails,
    failedEmails: res.failedEmails,
  };
}

async function updateMailPlusCustomerStatusOnServer(
  mode: 'deactivate' | 'activate',
  options: MailPlusCustomerStatusOptions
): Promise<MailPlusCustomerStatusResult> {
  const { leadId, nsId: explicitNsId, triggeredBy, deactivateStaff, activateStaff, staffEmails } = options;
  const actionLabel = mode === 'deactivate' ? 'Deactivation' : 'Activation';

  let staffDeactivation: MailPlusCustomerStatusResult['staffDeactivation'];
  if (mode === 'deactivate' && deactivateStaff && leadId) {
    staffDeactivation = await deactivateMailPlusStaffForCompanyOnServer(leadId).catch((err) => {
      console.warn(`[MailPlus Staff Deactivation] Non-fatal error for leadId="${leadId}":`, err);
      return undefined;
    });
  }

  let staffActivation: MailPlusCustomerStatusResult['staffActivation'];
  if (mode === 'activate' && activateStaff && (leadId || (staffEmails && staffEmails.length > 0))) {
    staffActivation = await activateMailPlusStaffForCompanyOnServer(
      leadId || '',
      staffEmails
    ).catch((err) => {
      console.warn(`[MailPlus Staff Activation] Non-fatal error for leadId="${leadId}":`, err);
      return undefined;
    });
  }

  try {
    const { compExists, leadExists, resolvedNsId } = await resolveMailPlusCustomerNsId(
      leadId,
      explicitNsId
    );

    if (!resolvedNsId) {
      console.warn(
        `[MailPlus Customer ${actionLabel}] No NetSuite ID (ns_id) found for leadId="${leadId || ''}". Skipping API call.`
      );
      return {
        success: false,
        message: 'No NetSuite ID (ns_id) found for customer.',
        ...(staffDeactivation ? { staffDeactivation } : {}),
        ...(staffActivation ? { staffActivation } : {}),
      };
    }

    cleanRecentStatusUpdates();
    const dedupeKey = `${mode}:${resolvedNsId}`;
    const lastSent = recentStatusUpdates.get(dedupeKey);
    if (lastSent && Date.now() - lastSent < 15000) {
      console.log(
        `[MailPlus Customer ${actionLabel}] Deduplicating recent ${mode} call for ns_id=${resolvedNsId}.`
      );
      return {
        success: true,
        nsId: resolvedNsId,
        message: `Customer ${mode === 'deactivate' ? 'deactivation' : 'activation'} already dispatched recently.`,
      };
    }
    recentStatusUpdates.set(dedupeKey, Date.now());

    const apiKey = getGeneralApiKey();

    if (!apiKey) {
      console.error(
        `[MailPlus Customer ${actionLabel}] Missing GENERAL_API_KEY environment variable.`
      );
      return {
        success: false,
        nsId: resolvedNsId,
        message: 'Missing GENERAL_API_KEY environment variable.',
      };
    }

    const baseUrl =
      mode === 'deactivate'
        ? MAILPLUS_DEACTIVATE_CUSTOMER_URL
        : MAILPLUS_ACTIVATE_CUSTOMER_URL;

    const url = `${baseUrl}?ns_id=${encodeURIComponent(resolvedNsId)}`;
    console.log(
      `[MailPlus Customer ${actionLabel}] Calling PUT ${url} (leadId: ${leadId || 'N/A'})...`
    );

    const response = await fetch(url, {
      method: 'PUT',
      headers: {
        'GENERAL-API-KEY': apiKey,
      },
      body: '',
    });

    const responseText = await response.text().catch(() => '');

    if (!response.ok) {
      console.error(
        `[MailPlus Customer ${actionLabel}] API failed for ns_id=${resolvedNsId} (HTTP ${response.status}): ${responseText}`
      );
      return {
        success: false,
        nsId: resolvedNsId,
        status: response.status,
        message: `MailPlus API returned HTTP ${response.status}${responseText ? `: ${responseText}` : ''}`,
      };
    }

    console.log(
      `[MailPlus Customer ${actionLabel}] Successfully ${mode === 'deactivate' ? 'deactivated' : 'activated'} customer ns_id=${resolvedNsId} in MailPlus.`
    );

    if (leadId) {
      const cleanLeadId = String(leadId).trim();
      const nowIso = new Date().toISOString();
      const updatePayload =
        mode === 'deactivate'
          ? {
              mailplusCustomerDeactivated: true,
              mailplusCustomerDeactivatedAt: nowIso,
              ...(triggeredBy ? { mailplusCustomerDeactivatedBy: triggeredBy } : {}),
            }
          : {
              mailplusCustomerDeactivated: false,
              mailplusCustomerActivatedAt: nowIso,
              ...(triggeredBy ? { mailplusCustomerActivatedBy: triggeredBy } : {}),
            };
      const updatePromises: Promise<any>[] = [];
      if (compExists) {
        updatePromises.push(
          adminDb.collection('companies').doc(cleanLeadId).update(updatePayload).catch(() => {})
        );
      }
      if (leadExists) {
        updatePromises.push(
          adminDb.collection('leads').doc(cleanLeadId).update(updatePayload).catch(() => {})
        );
      }
      if (updatePromises.length > 0) {
        await Promise.all(updatePromises);
      }
    }

    return {
      success: true,
      nsId: resolvedNsId,
      status: response.status,
      message:
        mode === 'deactivate'
          ? 'Customer deactivated in RTA (ShipMate) successfully.'
          : 'Customer reactivated in RTA (ShipMate) successfully.',
      ...(staffDeactivation ? { staffDeactivation } : {}),
      ...(staffActivation ? { staffActivation } : {}),
    };
  } catch (error: any) {
    console.error(`[MailPlus Customer ${actionLabel}] Fatal error:`, error);
    return {
      success: false,
      nsId: explicitNsId,
      message:
        error?.message ||
        `Unexpected error calling MailPlus ${mode === 'deactivate' ? 'deactivate_customer' : 'activate_customer'} API.`,
    };
  }
}

/**
 * Calls the MailPlus Deactivate Customer API:
 * PUT https://app.mailplus.com.au/api/v1/general/customers/deactivate_customer?ns_id=<ns_id>
 * Header: GENERAL-API-KEY: <process.env.GENERAL_API_KEY>
 */
export async function deactivateMailPlusCustomerOnServer(
  options: DeactivateMailPlusCustomerOptions
): Promise<DeactivateMailPlusCustomerResult> {
  return updateMailPlusCustomerStatusOnServer('deactivate', options);
}

/**
 * Calls the MailPlus Activate Customer API:
 * PUT https://app.mailplus.com.au/api/v1/general/customers/activate_customer?ns_id=<ns_id>
 * Header: GENERAL-API-KEY: <process.env.GENERAL_API_KEY>
 */
export async function activateMailPlusCustomerOnServer(
  options: MailPlusCustomerStatusOptions
): Promise<MailPlusCustomerStatusResult> {
  return updateMailPlusCustomerStatusOnServer('activate', options);
}

/**
 * Calls the MailPlus Change Company Name API:
 * POST https://app.mailplus.com.au/api/v1/general/customers/change_company_name
 * Header: GENERAL-API-KEY: <process.env.GENERAL_API_KEY>
 * Body: { "ns_id": "<ns_id>", "company_name": "<rtaDisplayName>" }
 */
export async function changeMailPlusCustomerCompanyNameOnServer(
  options: ChangeMailPlusCustomerCompanyNameOptions
): Promise<MailPlusCustomerStatusResult> {
  const { leadId, nsId: explicitNsId, companyName } = options;
  const cleanCompanyName = String(companyName || '').trim();

  if (!cleanCompanyName) {
    return {
      success: false,
      nsId: explicitNsId,
      message: 'Company name (RTA Display Name) is required.',
    };
  }

  try {
    const { resolvedNsId } = await resolveMailPlusCustomerNsId(leadId, explicitNsId);

    if (!resolvedNsId) {
      console.warn(
        `[MailPlus Change Company Name] No NetSuite ID (ns_id) found for leadId="${leadId || ''}". Skipping API call.`
      );
      return {
        success: false,
        message: 'No NetSuite ID (ns_id) found for customer.',
      };
    }

    cleanRecentStatusUpdates();
    const dedupeKey = `change_company_name:${resolvedNsId}:${cleanCompanyName}`;
    const lastSent = recentStatusUpdates.get(dedupeKey);
    if (lastSent && Date.now() - lastSent < 15000) {
      console.log(
        `[MailPlus Change Company Name] Deduplicating recent update for ns_id=${resolvedNsId}.`
      );
      return {
        success: true,
        nsId: resolvedNsId,
        message: 'RTA Display Name update already dispatched recently.',
      };
    }
    recentStatusUpdates.set(dedupeKey, Date.now());

    const apiKey = getGeneralApiKey();
    if (!apiKey) {
      console.error(
        '[MailPlus Change Company Name] Missing GENERAL_API_KEY environment variable.'
      );
      return {
        success: false,
        nsId: resolvedNsId,
        message: 'Missing GENERAL_API_KEY environment variable.',
      };
    }

    console.log(
      `[MailPlus Change Company Name] Calling POST ${MAILPLUS_CHANGE_COMPANY_NAME_URL} for ns_id=${resolvedNsId} (leadId: ${leadId || 'N/A'})...`
    );

    const response = await fetch(MAILPLUS_CHANGE_COMPANY_NAME_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'GENERAL-API-KEY': apiKey,
      },
      body: JSON.stringify({
        ns_id: resolvedNsId,
        company_name: cleanCompanyName,
      }),
    });

    const responseText = await response.text().catch(() => '');

    if (!response.ok) {
      console.error(
        `[MailPlus Change Company Name] API failed for ns_id=${resolvedNsId} (HTTP ${response.status}): ${responseText}`
      );
      return {
        success: false,
        nsId: resolvedNsId,
        status: response.status,
        message: `MailPlus API returned HTTP ${response.status}${responseText ? `: ${responseText}` : ''}`,
      };
    }

    console.log(
      `[MailPlus Change Company Name] Successfully updated RTA Display Name for ns_id=${resolvedNsId} in MailPlus.`
    );

    return {
      success: true,
      nsId: resolvedNsId,
      status: response.status,
      message: 'RTA Display Name updated in MailPlus successfully.',
    };
  } catch (error: any) {
    console.error('[MailPlus Change Company Name] Fatal error:', error);
    return {
      success: false,
      nsId: explicitNsId,
      message:
        error?.message ||
        'Unexpected error calling MailPlus change_company_name API.',
    };
  }
}
