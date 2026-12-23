
'use server';

import {
  AM_SALES_REP_ID_MAP as HELPER_AM_SALES_REP_ID_MAP,
  buildNetSuite1900RequestData,
  formatCommDateForNetSuite1900,
  resolveNetSuiteServiceItem,
  resolvePreferredNumericContactId,
  type CatalogServiceLike,
  type NetSuite1900Operation,
  type NetSuite1900ServiceInput,
} from '@/lib/netsuite-1900-helper';
import { adminDb } from '@/services/firebase-server';

/**
 * @fileoverview Server action to proxy Services free trial requests to NetSuite.
 */

interface ServiceTrialPayload {
  leadId: string;
  services: {
    service: string;
    frequency: string[] | 'Adhoc';
    rate: number;
  }[];
  trialPeriod: string[]; // Array of 'DD/MM/YYYY' strings
  accountManagerName?: string;
}

interface NetSuiteResponse {
  success: boolean;
  message: string;
  commRegId?: string;
  dynamicScfUrl?: string;
  requestUrl?: string;
  requestData?: any;
  statusCode?: number;
  rawResponse?: any;
  script2514Status?: number;
}

export async function initiateServicesTrial(payload: ServiceTrialPayload): Promise<NetSuiteResponse> {
    const { leadId, services, trialPeriod } = payload;
    
    if (!leadId || !services || services.length === 0 || !trialPeriod || trialPeriod.length === 0) {
        const errorMsg = 'Invalid payload: leadId, services, and trialPeriod are required.';
        console.error(`[Services Trial Proxy Error] ${errorMsg}`);
        return { success: false, message: errorMsg };
    }

    const baseUrl = "https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl";
    const params = new URLSearchParams({
        script: "2306",
        deploy: "1",
        compid: "1048144",
        "ns-at": "AAEJ7tMQvFqILU5xNSJOhmHaWbX9Nmn6KtyJWAhcM3YnOru5ggU",
        leadId: leadId,
    });

    if (payload.accountManagerName) {
        params.append('accountManagerName', payload.accountManagerName);
    }
    
    services.forEach((s, index) => {
        params.append(`service_${index + 1}`, s.service);
        params.append(`frequency_${index + 1}`, Array.isArray(s.frequency) ? s.frequency.join(',') : s.frequency);
        params.append(`rate_${index + 1}`, s.rate.toString());
    });

    params.append('trialPeriod', JSON.stringify(trialPeriod));

    const url = `${baseUrl}?${params.toString()}`;

    console.log(`[Services Trial Proxy] Sending request for lead ${leadId} to NetSuite...`);
    console.log(`[Services Trial Proxy] URL: ${url}`);

    try {
        const response = await fetch(url, { method: 'GET' });

        if (!response.ok) {
            const errorBody = await response.text();
            console.error(`[Services Trial Proxy Error] Status: ${response.status}, URL: ${url}, Body: ${errorBody}`);
            return { success: false, message: `NetSuite API request failed with status ${response.status}.` };
        }

        const responseBody = await response.json();
        console.log(`[Services Trial Proxy] Successfully received response for lead ${leadId}. Response:`, responseBody);
        
        return responseBody as NetSuiteResponse;

    } catch (error: any) {
        console.error("[Services Trial Proxy] A fatal error occurred during fetch:", error);
        return { success: false, message: `An unexpected error occurred: ${error.message}` };
    }
}

const AM_SALES_REP_ID_MAP: Record<string, string> = {
  'Kerina Helliwell': '696160',
  'Lee Russell': '668711',
  'Luke Forbes': '653718',
  'Ankith Ravindran': '409635',
};

export interface QuoteServicePayload {
  operation?: "quoteCustomer" | "signCustomer";
  customerId: string;
  contactId: string;
  salesRecordId: string;
  salesRepId?: string;
  accountManagerId?: string;
  accountManagerName?: string;
  userEmail?: string;
  commDate: string;
  createShipMateAccount?: boolean;
  services: {
    id: string;
    name: string;
    price: string;
    freq: string;
  }[];
}

export async function submitServiceQuote(payload: QuoteServicePayload): Promise<NetSuiteResponse> {
    const baseUrl = "https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc";
    
    const { operation = "quoteCustomer", accountManagerName = "", userEmail = "", contactId, ...restPayload } = payload;
    
    const resolvedId = (accountManagerName && AM_SALES_REP_ID_MAP[accountManagerName]) || payload.accountManagerId || payload.salesRepId || "";
    const trimmedUserEmail = String(userEmail || "").trim();

    // NetSuite API 1900 requires purely numeric contact IDs
    const rawContactId = String(contactId || "").trim();
    const safeNumericContactId = /^\d+$/.test(rawContactId) ? rawContactId : "";

    const requestParams: Record<string, any> = {
        ...restPayload,
        contactId: safeNumericContactId,
        salesRepId: resolvedId,
        accountManagerId: resolvedId,
        accountManagerName: accountManagerName,
        ...(trimmedUserEmail ? { userEmail: trimmedUserEmail } : {}),
        dateArray: []
    };

    const requestData = {
        operation: operation,
        requestParams
    };
    
    let url = `${baseUrl}&requestData=${encodeURIComponent(JSON.stringify(requestData))}`;
    if (accountManagerName) {
        url += `&accountManagerName=${encodeURIComponent(accountManagerName)}`;
    }
    if (resolvedId) {
        url += `&accountManagerId=${encodeURIComponent(resolvedId)}`;
    }
    if (trimmedUserEmail) {
        url += `&userEmail=${encodeURIComponent(trimmedUserEmail)}`;
    }
    
    console.log(`[Submit ${operation} Proxy] Sending request for customer ${restPayload.customerId} to NetSuite...`);
    console.log(`[Submit ${operation} Proxy] Payload:`, requestData);

    try {
        const response = await fetch(url, { method: 'GET' });

        if (!response.ok) {
            const errorBody = await response.text();
            console.error(`[Submit Quote Proxy Error] Status: ${response.status}, Body: ${errorBody}`);
            return { success: false, message: `NetSuite API request failed with status ${response.status}.` };
        }

        const responseBody = await response.json();
        console.log(`[Submit ${operation} Proxy] Successfully received response:`, responseBody);
        
        return { 
            success: true, 
            message: 'Quote submitted successfully.',
            commRegId: responseBody.commRegId,
            dynamicScfUrl: responseBody.dynamicScfUrl,
            requestUrl: url,
            requestData: requestData
        };
    } catch (error: any) {
        console.error("[Submit Quote Proxy] A fatal error occurred during fetch:", error);
        return { 
            success: false, 
            message: `An unexpected error occurred: ${error.message}`,
            requestUrl: url,
            requestData: requestData
        };
    }
}

export interface ReprocessNetSuite1900Payload {
  operation: NetSuite1900Operation;
  customerId?: string;
  contactId?: string;
  salesRecordId?: string;
  salesRepId?: string;
  accountManagerId?: string;
  accountManagerName?: string;
  userEmail?: string;
  commDate?: string;
  createShipMateAccount?: boolean;
  services?: {
    id: string;
    name: string;
    price: string;
    freq: string;
  }[];
  comRegId?: string;
  triggerScript2514OnScfSign?: boolean;
}

const NETSUITE_1900_BASE_URL =
  "https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=1900&deploy=2&compid=1048144&ns-at=AAEJ7tMQubKtieJuj6WwyGZO8oUmYeVsGjJVKqWKrTXbBqMNWuc";

/**
 * Admin/Superadmin server action to reprocess a Quote, Sign Up, or SCF Acceptance
 * by recalling NetSuite Scriptlet 1900 with verified/overridden parameters.
 */
export async function reprocessNetSuite1900(
  payload: ReprocessNetSuite1900Payload
): Promise<NetSuiteResponse> {
  const { operation } = payload;

  if (operation === "signCustomerSCF" && !String(payload.comRegId || "").trim()) {
    return {
      success: false,
      message: "Commencement Register ID (comRegId) is required for signCustomerSCF.",
    };
  }

  if (operation !== "signCustomerSCF" && !String(payload.customerId || "").trim()) {
    return {
      success: false,
      message: "NetSuite Customer ID (customerId) is required.",
    };
  }

  const requestData = buildNetSuite1900RequestData(payload);
  const amName = String(payload.accountManagerName || "").trim();
  const trimmedUserEmail = String(payload.userEmail || "").trim();
  const resolvedId =
    (amName && HELPER_AM_SALES_REP_ID_MAP[amName]) ||
    String(payload.accountManagerId || payload.salesRepId || "").trim();

  let url = `${NETSUITE_1900_BASE_URL}&requestData=${encodeURIComponent(JSON.stringify(requestData))}`;
  if (operation !== "signCustomerSCF") {
    if (amName) {
      url += `&accountManagerName=${encodeURIComponent(amName)}`;
    }
    if (resolvedId) {
      url += `&accountManagerId=${encodeURIComponent(resolvedId)}`;
    }
  }
  if (trimmedUserEmail) {
    url += `&userEmail=${encodeURIComponent(trimmedUserEmail)}`;
  }

  console.log(`[Reprocess NetSuite 1900] Calling ${operation}...`);

  try {
    const response = await fetch(url, { method: "GET" });
    const responseText = await response.text();

    let parsedBody: any = null;
    try {
      parsedBody = JSON.parse(responseText);
    } catch {
      parsedBody = null;
    }

    if (!response.ok) {
      return {
        success: false,
        statusCode: response.status,
        message: `NetSuite API 1900 returned HTTP ${response.status}.`,
        requestUrl: url,
        requestData,
        rawResponse: parsedBody ?? responseText,
      };
    }

    if (parsedBody && (parsedBody.success === false || parsedBody.error)) {
      return {
        success: false,
        statusCode: response.status,
        message: String(parsedBody.message || parsedBody.error || "NetSuite API 1900 reported an error."),
        requestUrl: url,
        requestData,
        rawResponse: parsedBody,
      };
    }

    if (operation === "signCustomerSCF") {
      const isScfSuccess =
        responseText.includes("Commencement Register signed successfully.") ||
        responseText.includes("comRegId") ||
        responseText.includes("scriptlet.nl") ||
        parsedBody?.success === true;

      if (!isScfSuccess) {
        return {
          success: false,
          statusCode: response.status,
          message: "NetSuite API 1900 did not confirm Commencement Register sign-off.",
          requestUrl: url,
          requestData,
          rawResponse: parsedBody ?? responseText,
        };
      }

      let script2514Status: number | undefined;
      if (payload.triggerScript2514OnScfSign && payload.customerId) {
        const nsUrl2 = `https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2514&deploy=1&compid=1048144&ns-at=AAEJ7tMQJhlGIUNNmxKFwd5sprCqoBuWrh_H7J14_qzpLd1ajvg&salesRep=${encodeURIComponent(amName)}&outcome=${encodeURIComponent("Sign Up")}&leadId=${encodeURIComponent(String(payload.customerId).trim())}`;
        try {
          const res2 = await fetch(nsUrl2, { method: "GET" });
          script2514Status = res2.status;
        } catch (err2) {
          console.error("[Reprocess NetSuite 1900] Script 2514 error:", err2);
        }
      }

      return {
        success: true,
        statusCode: response.status,
        message: "NetSuite API 1900 (signCustomerSCF) executed successfully.",
        requestUrl: url,
        requestData,
        rawResponse: parsedBody ?? responseText,
        script2514Status,
      };
    }

    return {
      success: true,
      statusCode: response.status,
      message: `NetSuite API 1900 (${operation}) executed successfully.`,
      commRegId: parsedBody?.commRegId ? String(parsedBody.commRegId) : undefined,
      dynamicScfUrl: parsedBody?.dynamicScfUrl ? String(parsedBody.dynamicScfUrl) : undefined,
      requestUrl: url,
      requestData,
      rawResponse: parsedBody ?? responseText,
    };
  } catch (error: any) {
    console.error("[Reprocess NetSuite 1900] Fatal fetch error:", error);
    return {
      success: false,
      message: `Network/fetch error calling NetSuite API 1900: ${error?.message || String(error)}`,
      requestUrl: url,
      requestData,
    };
  }
}

export interface SyncCompanySignedToNetSuite1900Params {
  leadId: string;
  nsId?: string;
  commDate?: string;
  userEmail?: string;
  createShipMateAccount?: boolean;
  servicesOverride?: NetSuite1900ServiceInput[];
}

/**
 * Calls NetSuite Scriptlet 1900 (`signCustomer`) using the same payload structure
 * as the sign-up process whenever an existing company's status is brought back to Signed.
 */
export async function syncCompanySignedToNetSuite1900(
  params: SyncCompanySignedToNetSuite1900Params
): Promise<NetSuiteResponse> {
  const leadId = String(params.leadId || '').trim();
  if (!leadId) {
    return { success: false, message: 'leadId is required for NetSuite 1900 signCustomer sync.' };
  }

  try {
    const compRef = adminDb.collection('companies').doc(leadId);
    const leadRef = adminDb.collection('leads').doc(leadId);
    const [compSnap, leadSnap, servicesSnap] = await Promise.all([
      compRef.get(),
      leadRef.get(),
      adminDb.collection('services').get().catch(() => null),
    ]);

    if (!compSnap.exists && !leadSnap.exists) {
      return { success: false, message: `Company/Lead ${leadId} not found.` };
    }

    const docData: Record<string, any> = {
      ...(leadSnap.exists ? leadSnap.data() : {}),
      ...(compSnap.exists ? compSnap.data() : {}),
    };

    const customerId = String(
      params.nsId ||
      docData.internalid ||
      docData.netsuiteId ||
      docData.internalId ||
      docData.entityId ||
      (/^\d+$/.test(leadId) ? leadId : '')
    ).trim();

    if (!customerId) {
      return {
        success: false,
        message: 'No NetSuite Customer ID found for company; skipped NetSuite 1900 signCustomer.',
      };
    }

    const contacts: Array<Record<string, any>> = Array.isArray(docData.contacts)
      ? [...docData.contacts]
      : [];

    if (contacts.length === 0) {
      const [compContactsSnap, leadContactsSnap] = await Promise.all([
        compSnap.exists ? compRef.collection('contacts').get().catch(() => null) : Promise.resolve(null),
        leadSnap.exists ? leadRef.collection('contacts').get().catch(() => null) : Promise.resolve(null),
      ]);
      const seenContactIds = new Set<string>();
      for (const snap of [compContactsSnap, leadContactsSnap]) {
        snap?.docs.forEach((d) => {
          if (!seenContactIds.has(d.id)) {
            seenContactIds.add(d.id);
            contacts.push({ id: d.id, ...d.data() });
          }
        });
      }
    }

    const contactId = resolvePreferredNumericContactId(
      contacts,
      docData.serviceCommencementContactId || docData.contactId || null
    );

    const catalogServices: CatalogServiceLike[] = servicesSnap
      ? servicesSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      : [];

    const rawServices: NetSuite1900ServiceInput[] =
      Array.isArray(params.servicesOverride) && params.servicesOverride.length > 0
        ? params.servicesOverride
        : Array.isArray(docData.services)
          ? docData.services
          : [];

    const resolvedServices = rawServices.map((s) => resolveNetSuiteServiceItem(s, catalogServices));

    const accountManagerName = String(
      docData.accountManagerAssigned || docData.salesRepAssigned || ''
    ).trim();
    const salesRepId =
      (accountManagerName && HELPER_AM_SALES_REP_ID_MAP[accountManagerName]) ||
      String(docData.salesRepId || docData.accountManagerId || '').trim();

    const todaySydneyYmd = new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
    const commDate =
      formatCommDateForNetSuite1900(params.commDate) ||
      formatCommDateForNetSuite1900(todaySydneyYmd);

    const nsResponse = await submitServiceQuote({
      operation: 'signCustomer',
      customerId,
      contactId,
      salesRecordId: String(docData.salesRecordInternalId || '').trim(),
      salesRepId,
      services: resolvedServices,
      commDate,
      accountManagerName: accountManagerName || undefined,
      userEmail: params.userEmail ? String(params.userEmail).trim() : undefined,
      createShipMateAccount:
        params.createShipMateAccount ?? (Boolean(docData.createShipMateAccount) || undefined),
    });

    if (nsResponse.success) {
      const syncUpdates: Record<string, any> = {
        syncedWithNetSuite: true,
        lastSyncedWithNetSuite: new Date().toISOString(),
      };
      if (nsResponse.commRegId) {
        syncUpdates.commRegId = nsResponse.commRegId;
      }
      if (nsResponse.dynamicScfUrl) {
        syncUpdates.dynamicScfUrl = nsResponse.dynamicScfUrl;
      }
      await Promise.all([
        compSnap.exists ? compRef.update(syncUpdates).catch(() => {}) : Promise.resolve(),
        leadSnap.exists ? leadRef.update(syncUpdates).catch(() => {}) : Promise.resolve(),
      ]);
    }

    return nsResponse;
  } catch (error: any) {
    console.error('[syncCompanySignedToNetSuite1900] Error:', error);
    return {
      success: false,
      message: error?.message || 'Unexpected error calling NetSuite 1900 signCustomer.',
    };
  }
}
