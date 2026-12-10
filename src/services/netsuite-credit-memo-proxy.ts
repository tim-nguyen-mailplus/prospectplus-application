'use server';

/**
 * NetSuite Customer Credit Memo Creation Proxy Service
 * Calls NetSuite Scriptlet 2672 (operation=createCreditMemo) to raise credit memos.
 */

export interface CreateCreditMemoLinePayload {
  itemId: string;
  qty?: string | number;
  rate?: string | number;
}

export interface CreateCreditMemoPayload {
  invoiceId: string;
  memo?: string;
  lines: CreateCreditMemoLinePayload[];
}

export interface NetSuiteCreditMemoSuccessResponse {
  success: true;
  creditMemoCreated: boolean | string;
  creditMemoId: string;
  creditMemoTranId?: string;
  creditDate?: string;
  rawResponse?: any;
}

export interface NetSuiteCreditMemoErrorResponse {
  success: false;
  error: string;
  rawResponse?: any;
}

export type NetSuiteCreditMemoResponse =
  | NetSuiteCreditMemoSuccessResponse
  | NetSuiteCreditMemoErrorResponse;

const NETSUITE_SCRIPTLET_BASE_URL =
  'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl';
const SCRIPT_ID = '2672';
const DEPLOY_ID = '1';
const COMP_ID = '1048144';
const NS_AT = 'AAEJ7tMQOZXYC6hnoY0E1O9_8yMjK8hIU9WFl4bilpE1Bhbs3a8';

export async function createCreditMemoInNetSuite(
  payload: CreateCreditMemoPayload
): Promise<NetSuiteCreditMemoResponse> {
  try {
    const cleanInvoiceId = String(payload.invoiceId || '').trim();
    if (!cleanInvoiceId) {
      return {
        success: false,
        error: 'invoiceId is required to create a credit memo in NetSuite.',
      };
    }

    const seenItemIds = new Set<string>();
    const formattedLines: Array<{ itemId: string; qty?: string; rate?: string }> = [];

    for (const line of payload.lines || []) {
      const rawItemId = String(line.itemId || '').trim();
      const itemId =
        rawItemId.toLowerCase() === 'fuel_surcharge' ? '10909' : rawItemId;
      if (!itemId) {
        return {
          success: false,
          error: 'Each credit memo line must include a valid NetSuite itemId.',
        };
      }
      if (seenItemIds.has(itemId)) {
        return {
          success: false,
          error: `Duplicate itemId "${itemId}" is not allowed; each invoice item can only be listed once.`,
        };
      }

      if (line.qty !== undefined && line.qty !== null && String(line.qty).trim() !== '') {
        const numericQty = Number(line.qty);
        if (!Number.isFinite(numericQty) || numericQty < 0) {
          return {
            success: false,
            error: `Invalid quantity "${line.qty}" for itemId "${itemId}".`,
          };
        }
        // NetSuite treats qty=0 as leaving the item off the credit memo
        if (numericQty === 0) {
          continue;
        }
      }

      seenItemIds.add(itemId);

      const formattedLine: { itemId: string; qty?: string; rate?: string } = { itemId };
      if (line.qty !== undefined && line.qty !== null && String(line.qty).trim() !== '') {
        formattedLine.qty = String(line.qty).trim();
      }
      if (line.rate !== undefined && line.rate !== null && String(line.rate).trim() !== '') {
        const numericRate = Number(line.rate);
        if (!Number.isFinite(numericRate) || numericRate < 0) {
          return {
            success: false,
            error: `Invalid rate "${line.rate}" for itemId "${itemId}".`,
          };
        }
        formattedLine.rate = numericRate.toFixed(2);
      }

      formattedLines.push(formattedLine);
    }

    if (formattedLines.length === 0) {
      return {
        success: false,
        error: 'At least one credit memo line item with quantity > 0 is required.',
      };
    }

    const cleanMemo = String(payload.memo || '').trim();
    const requestData: Record<string, any> = {
      invoiceId: cleanInvoiceId,
      ...(cleanMemo ? { memo: cleanMemo } : {}),
      lines: formattedLines,
    };

    const queryParams = new URLSearchParams({
      script: SCRIPT_ID,
      deploy: DEPLOY_ID,
      compid: COMP_ID,
      'ns-at': NS_AT,
      operation: 'createCreditMemo',
      requestData: JSON.stringify(requestData),
    });

    const targetUrl = `${NETSUITE_SCRIPTLET_BASE_URL}?${queryParams.toString()}`;
    console.log(
      `[NetSuite Credit Memo Proxy] Dispatching createCreditMemo for Invoice: ${cleanInvoiceId} (${formattedLines.length} lines)...`
    );

    const response = await fetch(targetUrl, {
      method: 'GET',
      headers: {
        Accept: 'application/json',
      },
      cache: 'no-store',
    });

    const responseText = await response.text();
    let responseData: any;
    try {
      responseData = JSON.parse(responseText);
    } catch {
      console.error(
        '[NetSuite Credit Memo Proxy] Non-JSON response returned by NetSuite:',
        responseText
      );
      return {
        success: false,
        error: `NetSuite returned a non-JSON response (HTTP ${response.status}): ${responseText.slice(0, 200)}`,
      };
    }

    if (responseData.error || responseData.err) {
      const errorMsg =
        typeof responseData.error === 'string'
          ? responseData.error
          : JSON.stringify(responseData.error || responseData.err);
      console.error('[NetSuite Credit Memo Proxy] NetSuite returned error:', errorMsg);
      return {
        success: false,
        error: errorMsg || 'An error occurred in NetSuite while creating credit memo.',
        rawResponse: responseData,
      };
    }

    const creditMemoCreated = Boolean(responseData.creditMemoCreated);
    const creditMemoId = responseData.creditMemoId
      ? String(responseData.creditMemoId).trim()
      : '';

    if (!creditMemoCreated || !creditMemoId) {
      return {
        success: false,
        error:
          'NetSuite response did not confirm creditMemoCreated and creditMemoId.',
        rawResponse: responseData,
      };
    }

    const creditMemoTranId = responseData.creditMemoTranId
      ? String(responseData.creditMemoTranId).trim()
      : undefined;

    console.log(
      `[NetSuite Credit Memo Proxy] Credit Memo created. ID: ${creditMemoId}, TranId: ${creditMemoTranId || '(none)'}`
    );

    return {
      success: true,
      creditMemoCreated: responseData.creditMemoCreated,
      creditMemoId,
      creditMemoTranId,
      creditDate: responseData.creditDate
        ? String(responseData.creditDate).trim()
        : undefined,
      rawResponse: responseData,
    };
  } catch (err: any) {
    console.error('[NetSuite Credit Memo Proxy] Network or execution error:', err);
    return {
      success: false,
      error: err?.message || 'Failed to communicate with NetSuite API.',
    };
  }
}
