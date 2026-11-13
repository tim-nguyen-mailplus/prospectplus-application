/**
 * Helper utilities for diagnosing, parsing, and recovering from errors
 * during bulk import operations (Bills and Invoices).
 */

export interface FailedBatchRecord<T = any> {
  batchNumber: number;
  totalBatches: number;
  itemCount: number;
  items: T[];
  statusCode?: number;
  errorMessage: string;
  errorCause: string;
  timestamp?: string;
}

export interface ParsedImportError {
  message: string;
  cause: string;
  statusCode?: number;
  isRetryable: boolean;
}

/**
 * Parses HTTP responses (including non-JSON HTML error pages like 504 / 502)
 * into a human-readable error message and detailed root-cause diagnosis.
 */
export async function parseResponseError(
  response: Response,
  batchNumber: number,
  totalBatches: number,
  importType: 'bills' | 'invoices' = 'bills'
): Promise<ParsedImportError> {
  const statusCode = response.status;
  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }

  let jsonMsg = '';
  if (text) {
    try {
      const parsed = JSON.parse(text);
      jsonMsg = parsed.message || parsed.error || '';
    } catch {
      // Response body is not JSON (e.g. Vercel / Gateway HTML 504 error)
    }
  }

  const isTimeout =
    statusCode === 504 ||
    text.includes('GATEWAY_TIMEOUT') ||
    text.includes('FUNCTION_INVOCATION_TIMEOUT') ||
    text.toLowerCase().includes('gateway timeout');

  const isBadGateway = statusCode === 502 || text.toLowerCase().includes('bad gateway');

  let cause = '';
  let isRetryable = false;

  if (isTimeout) {
    cause = `Server Execution Timeout (HTTP 504): The server exceeded its execution time limit while processing batch ${batchNumber}. In Firestore, querying parent ${importType === 'bills' ? 'customer invoices' : 'customer companies'
      } and performing bulk commits can take longer than the function timeout during peak database load.`;
    isRetryable = true;
  } else if (isBadGateway) {
    cause = `Bad Gateway (HTTP 502): The cloud runtime or proxy connection dropped before batch ${batchNumber} finished.`;
    isRetryable = true;
  } else if (statusCode === 500) {
    cause = jsonMsg
      ? `Internal Server Error (HTTP 500): ${jsonMsg}`
      : `Internal Server Error (HTTP 500): The database server encountered an unexpected error while writing batch ${batchNumber}.`;
    isRetryable = true;
  } else if (statusCode === 429) {
    cause = `Rate Limit Exceeded (HTTP 429): Firestore or database operations per second temporarily reached cloud quotas.`;
    isRetryable = true;
  } else if (statusCode === 413 || text.toLowerCase().includes('payload too large')) {
    cause = `Payload Too Large (HTTP 413): The batch size exceeded the HTTP request body size limit.`;
    isRetryable = false;
  } else if (statusCode === 400) {
    cause = `Bad Request (HTTP 400): ${jsonMsg || 'Data validation failed for one or more records in this batch.'}`;
    isRetryable = false;
  } else if (statusCode === 401 || statusCode === 403) {
    cause = `Authorization Error (HTTP ${statusCode}): ${jsonMsg || 'Your session expired or your account lacks permission to import these records.'}`;
    isRetryable = false;
  } else {
    cause =
      jsonMsg ||
      (text.length > 0 && text.length < 250
        ? text
        : `An unexpected HTTP ${statusCode} error occurred while importing batch ${batchNumber}.`);
    isRetryable = statusCode >= 500;
  }

  const message =
    jsonMsg ||
    (text && text.length < 120
      ? text
      : `Failed to import batch ${batchNumber} of ${totalBatches} (HTTP ${statusCode})`);

  return { message, cause, statusCode, isRetryable };
}

/**
 * Extracts error details from a browser or network exception.
 */
export function parseNetworkError(
  err: any,
  batchNumber: number,
  totalBatches: number
): ParsedImportError {
  const errStr = err?.message || String(err);
  let cause = '';
  const isAbort = err?.name === 'AbortError' || errStr.toLowerCase().includes('aborted');

  if (isAbort) {
    cause = 'Import process was cancelled by the user.';
  } else if (
    errStr.includes('Failed to fetch') ||
    errStr.includes('NetworkError') ||
    errStr.includes('ECONNRESET') ||
    errStr.includes('Load failed')
  ) {
    cause = `Network Disconnection: The browser connection to the server was lost or timed out before batch ${batchNumber} could complete.`;
  } else {
    cause = `Client Error: ${errStr}`;
  }

  return {
    message: errStr || `Failed to process batch ${batchNumber} of ${totalBatches}`,
    cause,
    statusCode: undefined,
    isRetryable: !isAbort
  };
}
