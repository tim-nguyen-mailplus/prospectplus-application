import {
  normalizeRtaDocumentId,
  serializeFirestoreValue,
} from './rta-invoice-sync-helper';

const INTERNAL_RTA_COMPANY_SYNC_FIELDS = new Set([
  'rtaSynced',
  'rtaSyncedAt',
  'rtaSyncStatus',
  'rtaSyncError',
  'rtaLastAttemptAt',
  'rtaSyncAttempts',
  'rtaId',
]);

/**
 * Returns true when a Firestore company document represents a currently Signed customer.
 */
export function isSignedCompanyData(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false;
  const customerStatus = String(data.customerStatus ?? '').trim().toLowerCase();
  const netsuiteLeadStatus = String(data.netsuiteLeadStatus ?? '').trim().toLowerCase();
  return customerStatus === 'signed' || netsuiteLeadStatus === 'customer - signed';
}

/**
 * Returns true if the Firestore company document is Signed and has not yet been synced to RTA.
 */
export function isCompanyEligibleForRtaSync(data: Record<string, unknown> | undefined): boolean {
  if (!isSignedCompanyData(data)) return false;
  if (data!.rtaSynced === true) return false;
  if (typeof data!.rtaSyncedAt === 'string' && data!.rtaSyncedAt.trim().length > 0) return false;
  if (data!.rtaSyncStatus === 'synced') return false;
  return true;
}

/**
 * Builds the outbound RTA company payload containing `Document ID` (from the
 * `companies` collection document ID) plus all serialized fields on the document.
 */
export function buildRtaCompanyPayload(
  docId: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    'Document ID': normalizeRtaDocumentId(docId),
  };

  for (const [key, value] of Object.entries(data || {})) {
    if (INTERNAL_RTA_COMPANY_SYNC_FIELDS.has(key) || key === 'Document ID') {
      continue;
    }
    if (value !== undefined) {
      payload[key] = serializeFirestoreValue(value);
    }
  }

  return payload;
}
