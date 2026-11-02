import { adminDb } from '@/services/firebase-server';

export interface DeactivateMailPlusCustomerOptions {
  leadId?: string;
  nsId?: string;
  triggeredBy?: string;
}

export interface DeactivateMailPlusCustomerResult {
  success: boolean;
  nsId?: string;
  status?: number;
  message: string;
}

const MAILPLUS_DEACTIVATE_CUSTOMER_URL =
  'https://app.mailplus.com.au/api/v1/general/customers/deactivate_customer';

const recentDeactivations = new Map<string, number>();

function cleanRecentDeactivations() {
  const now = Date.now();
  for (const [key, ts] of recentDeactivations.entries()) {
    if (now - ts > 15000) {
      recentDeactivations.delete(key);
    }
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
  const { leadId, nsId: explicitNsId } = options;

  try {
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
      (leadId && /^\d+$/.test(String(leadId).trim()) ? String(leadId).trim() : '');

    const resolvedNsId = String(candidateNsId || '').trim();

    if (!resolvedNsId) {
      console.warn(
        `[MailPlus Customer Deactivation] No NetSuite ID (ns_id) found for leadId="${leadId || ''}". Skipping API call.`
      );
      return {
        success: false,
        message: 'No NetSuite ID (ns_id) found for customer.',
      };
    }

    cleanRecentDeactivations();
    const lastSent = recentDeactivations.get(resolvedNsId);
    if (lastSent && Date.now() - lastSent < 15000) {
      console.log(
        `[MailPlus Customer Deactivation] Deduplicating recent deactivation call for ns_id=${resolvedNsId}.`
      );
      return {
        success: true,
        nsId: resolvedNsId,
        message: 'Customer deactivation already dispatched recently.',
      };
    }
    recentDeactivations.set(resolvedNsId, Date.now());

    const apiKey =
      process.env.GENERAL_API_KEY ||
      process.env.RTA_GENERAL_API_KEY ||
      process.env.MAILPLUS_GENERAL_API_KEY;

    if (!apiKey) {
      console.error(
        '[MailPlus Customer Deactivation] Missing GENERAL_API_KEY environment variable.'
      );
      return {
        success: false,
        nsId: resolvedNsId,
        message: 'Missing GENERAL_API_KEY environment variable.',
      };
    }

    const url = `${MAILPLUS_DEACTIVATE_CUSTOMER_URL}?ns_id=${encodeURIComponent(resolvedNsId)}`;
    console.log(
      `[MailPlus Customer Deactivation] Calling PUT ${url} (leadId: ${leadId || 'N/A'})...`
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
        `[MailPlus Customer Deactivation] API failed for ns_id=${resolvedNsId} (HTTP ${response.status}): ${responseText}`
      );
      return {
        success: false,
        nsId: resolvedNsId,
        status: response.status,
        message: `MailPlus API returned HTTP ${response.status}${responseText ? `: ${responseText}` : ''}`,
      };
    }

    console.log(
      `[MailPlus Customer Deactivation] Successfully deactivated customer ns_id=${resolvedNsId} in MailPlus.`
    );

    if (leadId) {
      const cleanLeadId = String(leadId).trim();
      const nowIso = new Date().toISOString();
      const deactPayload = {
        mailplusCustomerDeactivated: true,
        mailplusCustomerDeactivatedAt: nowIso,
      };
      const updatePromises: Promise<any>[] = [];
      if (compExists) {
        updatePromises.push(
          adminDb.collection('companies').doc(cleanLeadId).update(deactPayload).catch(() => {})
        );
      }
      if (leadExists) {
        updatePromises.push(
          adminDb.collection('leads').doc(cleanLeadId).update(deactPayload).catch(() => {})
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
      message: 'Customer deactivated in MailPlus successfully.',
    };
  } catch (error: any) {
    console.error('[MailPlus Customer Deactivation] Fatal error:', error);
    return {
      success: false,
      nsId: explicitNsId,
      message: error?.message || 'Unexpected error calling MailPlus deactivate_customer API.',
    };
  }
}
