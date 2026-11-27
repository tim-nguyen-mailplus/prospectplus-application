'use server';

/**
 * NetSuite Customer Invoice Creation Proxy Service
 * Calls NetSuite Scriptlet 2672 to create customer invoices.
 */

export interface NetSuiteInvoiceLineItem {
  qty: string | number;
  amount: string | number;
  itemId: string;
  itemName: string;
  rate: string | number;
  itemDetails?: string;
}

export interface NetSuiteAdminFeeRow {
  qty: string | number;
  rate: string | number;
}

export interface CreateCustomerInvoicePayload {
  customerId: string;
  franchiseeId: string;
  location?: string;
  department?: string;
  customerPo?: string;
  poNumber?: string;
  periodStartDate: string; // DD/MM/YYYY
  periodEndDate: string;   // DD/MM/YYYY
  invoiceDate?: string;
  tranDate?: string;
  invoiceType?: string;
  lines: NetSuiteInvoiceLineItem[];
  adminFeeRows?: NetSuiteAdminFeeRow[];
}

export interface NetSuiteInvoiceSuccessResponse {
  success: true;
  invoiceCreated: boolean | string;
  invoiceId: string;
  invoiceTranId?: string;
  lpoInvoiceId?: string;
  invoiceCustomerId?: string;
  resolvedCustomerId?: string;
  rawResponse?: any;
}

export interface NetSuiteInvoiceErrorResponse {
  success: false;
  error: string;
  rawResponse?: any;
}

export type NetSuiteInvoiceResponse = NetSuiteInvoiceSuccessResponse | NetSuiteInvoiceErrorResponse;

export interface UpdateCustomerInvoicePayload {
  invoiceId: string;
  lines?: NetSuiteInvoiceLineItem[];
  adminFeeRows?: NetSuiteAdminFeeRow[];
}

export interface NetSuiteInvoiceUpdateSuccessResponse {
  success: true;
  invoiceUpdated: boolean | string;
  invoiceId: string;
  invoiceTranId?: string;
  lpoInvoiceUpdated?: boolean | string;
  lpoInvoiceId?: string;
  rawResponse?: any;
}

export type NetSuiteInvoiceUpdateResponse =
  | NetSuiteInvoiceUpdateSuccessResponse
  | NetSuiteInvoiceErrorResponse;

const NETSUITE_SCRIPTLET_BASE_URL = 'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl';
const SCRIPT_ID = '2672';
const DEPLOY_ID = '1';
const COMP_ID = '1048144';
const NS_AT = 'AAEJ7tMQOZXYC6hnoY0E1O9_8yMjK8hIU9WFl4bilpE1Bhbs3a8';

function extractInvoiceTranId(data: any): string | undefined {
  const raw = data?.invoiceTranId ?? data?.tranId ?? data?.tranid;
  if (raw === undefined || raw === null) return undefined;
  const trimmed = String(raw).trim();
  return trimmed || undefined;
}

export async function createCustomerInvoiceInNetSuite(
  payload: CreateCustomerInvoicePayload
): Promise<NetSuiteInvoiceResponse> {
  try {
    if (!payload.customerId || !payload.franchiseeId) {
      return {
        success: false,
        error: 'Both customerId and franchiseeId are required to create an invoice in NetSuite.'
      };
    }

    // Exclude fuel surcharge line items from being passed to NetSuite API
    const sanitizedLines = (payload.lines || []).filter(line => {
      const name = String(line.itemName || '').toLowerCase().trim();
      const id = String(line.itemId || '').toLowerCase().trim();
      const details = String(line.itemDetails || '').toLowerCase().trim();
      return (
        id !== 'fuel_surcharge' &&
        !id.includes('fuel_surcharge') &&
        !name.includes('fuel surcharge') &&
        !details.includes('fuel surcharge')
      );
    });

    if (sanitizedLines.length === 0) {
      return {
        success: false,
        error: 'At least one invoice line item is required.'
      };
    }

    const poVal = (payload.customerPo || payload.poNumber || '').trim();

    // Format and sanitize string values for payload
    const formattedPayload = {
      customerId: String(payload.customerId).trim(),
      franchiseeId: String(payload.franchiseeId).trim(),
      ...(payload.location ? { location: String(payload.location).trim() } : {}),
      ...(payload.department ? { department: String(payload.department).trim() } : {}),
      ...(poVal ? { customerPo: poVal, poNumber: poVal, otherrefnum: poVal } : {}),
      periodStartDate: String(payload.periodStartDate).trim(),
      periodEndDate: String(payload.periodEndDate).trim(),
      ...(payload.invoiceDate || payload.tranDate ? { invoiceDate: String(payload.invoiceDate || payload.tranDate).trim(), tranDate: String(payload.tranDate || payload.invoiceDate).trim() } : {}),
      ...(payload.invoiceType ? { invoiceType: String(payload.invoiceType).trim() } : {}),
      lines: sanitizedLines.map(line => {
        const cleanItemDetails = String(line.itemDetails || '').trim();
        return {
          qty: String(line.qty ?? '1'),
          amount: typeof line.amount === 'number' ? line.amount.toFixed(2) : String(line.amount || '0.00'),
          itemId: String(line.itemId || '').trim(),
          itemName: String(line.itemName || '').trim(),
          rate: typeof line.rate === 'number' ? line.rate.toFixed(2) : String(line.rate || '0.00'),
          ...(cleanItemDetails ? { itemDetails: cleanItemDetails } : {})
        };
      }),
      adminFeeRows: (payload.adminFeeRows || []).map(row => ({
        qty: String(row.qty ?? '1'),
        rate: typeof row.rate === 'number' ? row.rate.toFixed(2) : String(row.rate || '9.00')
      }))
    };

    const queryParams = new URLSearchParams({
      script: SCRIPT_ID,
      deploy: DEPLOY_ID,
      compid: COMP_ID,
      'ns-at': NS_AT,
      operation: 'createCustomerInvoice',
      requestData: JSON.stringify(formattedPayload)
    });

    const targetUrl = `${NETSUITE_SCRIPTLET_BASE_URL}?${queryParams.toString()}`;

    console.log(`[NetSuite Invoice Proxy] Dispatching createCustomerInvoice for Customer: ${formattedPayload.customerId}...`);

    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json'
      },
      cache: 'no-store'
    });

    const responseText = await response.text();
    let responseData: any;

    try {
      responseData = JSON.parse(responseText);
    } catch {
      console.error('[NetSuite Invoice Proxy] Non-JSON response returned by NetSuite:', responseText);
      return {
        success: false,
        error: `NetSuite returned a non-JSON response (HTTP ${response.status}): ${responseText.slice(0, 200)}`
      };
    }

    // Check if error is present in response body
    if (responseData.error || responseData.err) {
      const errorMsg = typeof responseData.error === 'string'
        ? responseData.error
        : JSON.stringify(responseData.error || responseData.err);
      console.error('[NetSuite Invoice Proxy] NetSuite returned error:', errorMsg);
      return {
        success: false,
        error: errorMsg || 'An error occurred in NetSuite while generating invoice.',
        rawResponse: responseData
      };
    }

    // Validate expected success fields
    const invoiceId = responseData.invoiceId || responseData.id || responseData.internalId;
    if (responseData.invoiceCreated || invoiceId) {
      const invoiceTranId = extractInvoiceTranId(responseData);
      console.log(`[NetSuite Invoice Proxy] Invoice successfully created. Invoice ID: ${invoiceId}${invoiceTranId ? `, Tran ID: ${invoiceTranId}` : ''}`);
      return {
        success: true,
        invoiceCreated: responseData.invoiceCreated ?? true,
        invoiceId: String(invoiceId),
        invoiceTranId,
        lpoInvoiceId: responseData.lpoInvoiceId ? String(responseData.lpoInvoiceId) : undefined,
        invoiceCustomerId: responseData.invoiceCustomerId ? String(responseData.invoiceCustomerId) : undefined,
        resolvedCustomerId: responseData.resolvedCustomerId ? String(responseData.resolvedCustomerId) : undefined,
        rawResponse: responseData
      };
    }

    return {
      success: false,
      error: 'NetSuite response did not contain an invoiceId or invoiceCreated confirmation.',
      rawResponse: responseData
    };

  } catch (err: any) {
    console.error('[NetSuite Invoice Proxy] Network or execution error:', err);
    return {
      success: false,
      error: err?.message || 'Failed to communicate with NetSuite API.'
    };
  }
}

export async function updateCustomerInvoiceInNetSuite(
  payload: UpdateCustomerInvoicePayload
): Promise<NetSuiteInvoiceUpdateResponse> {
  try {
    const cleanInvoiceId = String(payload.invoiceId || '').trim().replace(/^#/, '');
    if (!cleanInvoiceId) {
      return {
        success: false,
        error: 'invoiceId is required to update an invoice in NetSuite.'
      };
    }

    // Exclude fuel surcharge line items from being passed to NetSuite API
    const sanitizedLines = (payload.lines || []).filter(line => {
      const name = String(line.itemName || '').toLowerCase().trim();
      const id = String(line.itemId || '').toLowerCase().trim();
      const details = String(line.itemDetails || '').toLowerCase().trim();
      return (
        id !== 'fuel_surcharge' &&
        !id.includes('fuel_surcharge') &&
        !name.includes('fuel surcharge') &&
        !details.includes('fuel surcharge')
      );
    });

    const formattedPayload = {
      invoiceId: cleanInvoiceId,
      lines: sanitizedLines.map(line => {
        const qNum = typeof line.qty === 'number' ? line.qty : parseFloat(String(line.qty ?? '0'));
        const rNum = typeof line.rate === 'number' ? line.rate : parseFloat(String(line.rate ?? '0'));
        const safeQty = isNaN(qNum) ? 0 : Math.max(0, qNum);
        const safeRate = isNaN(rNum) ? 0 : Math.max(0, rNum);
        const computedAmt =
          safeQty === 0
            ? '0.00'
            : typeof line.amount === 'number'
              ? line.amount.toFixed(2)
              : line.amount !== undefined && String(line.amount).trim() !== ''
                ? Number(parseFloat(String(line.amount)) || 0).toFixed(2)
                : (safeQty * safeRate).toFixed(2);

        const cleanItemDetails = String(line.itemDetails || '').trim();

        return {
          qty: String(safeQty),
          amount: computedAmt,
          itemId: String(line.itemId || '').trim(),
          itemName: String(line.itemName || '').trim(),
          rate: safeRate.toFixed(2),
          ...(cleanItemDetails ? { itemDetails: cleanItemDetails } : {})
        };
      }),
      adminFeeRows: (payload.adminFeeRows || []).map(row => ({
        qty: String(row.qty ?? '1'),
        rate: typeof row.rate === 'number' ? row.rate.toFixed(2) : String(row.rate || '9.00')
      }))
    };

    const queryParams = new URLSearchParams({
      script: SCRIPT_ID,
      deploy: DEPLOY_ID,
      compid: COMP_ID,
      'ns-at': NS_AT,
      operation: 'updateCustomerInvoice',
      requestData: JSON.stringify(formattedPayload)
    });

    const targetUrl = `${NETSUITE_SCRIPTLET_BASE_URL}?${queryParams.toString()}`;

    console.log(`[NetSuite Invoice Proxy] Dispatching updateCustomerInvoice for Invoice: ${cleanInvoiceId}...`);

    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        'Accept': 'application/json'
      },
      cache: 'no-store'
    });

    const responseText = await response.text();
    let responseData: any;

    try {
      responseData = JSON.parse(responseText);
    } catch {
      console.error('[NetSuite Invoice Proxy] Non-JSON response returned by NetSuite on update:', responseText);
      return {
        success: false,
        error: `NetSuite returned a non-JSON response (HTTP ${response.status}): ${responseText.slice(0, 200)}`
      };
    }

    // Check if error is present in response body (note: status code is still 200 on error with { error: "" })
    if (
      ('error' in responseData && responseData.error !== null && responseData.error !== undefined && responseData.error !== false) ||
      ('err' in responseData && responseData.err !== null && responseData.err !== undefined && responseData.err !== false) ||
      responseData.invoiceUpdated === false
    ) {
      const rawErr = responseData.error ?? responseData.err;
      const errorMsg = typeof rawErr === 'string'
        ? rawErr.trim()
        : rawErr
          ? JSON.stringify(rawErr)
          : '';
      console.error('[NetSuite Invoice Proxy] NetSuite returned update error:', errorMsg || responseData);
      return {
        success: false,
        error: errorMsg || 'The invoice was not updated successfully in NetSuite.',
        rawResponse: responseData
      };
    }

    const updatedId = responseData.invoiceId || responseData.id || responseData.internalId || cleanInvoiceId;
    if (responseData.invoiceUpdated || responseData.invoiceId) {
      const invoiceTranId = extractInvoiceTranId(responseData);
      console.log(`[NetSuite Invoice Proxy] Invoice successfully updated. Invoice ID: ${updatedId}${invoiceTranId ? `, Tran ID: ${invoiceTranId}` : ''}`);
      return {
        success: true,
        invoiceUpdated: responseData.invoiceUpdated ?? true,
        invoiceId: String(updatedId),
        invoiceTranId,
        lpoInvoiceUpdated: responseData.lpoInvoiceUpdated,
        lpoInvoiceId: responseData.lpoInvoiceId ? String(responseData.lpoInvoiceId) : undefined,
        rawResponse: responseData
      };
    }

    return {
      success: false,
      error: 'The invoice was not updated successfully in NetSuite.',
      rawResponse: responseData
    };
  } catch (err: any) {
    console.error('[NetSuite Invoice Proxy] Network or execution error during update:', err);
    return {
      success: false,
      error: err?.message || 'Failed to communicate with NetSuite API to update invoice.'
    };
  }
}
