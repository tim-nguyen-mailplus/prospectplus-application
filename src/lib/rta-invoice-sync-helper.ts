const INTERNAL_RTA_SYNC_FIELDS = new Set([
  'rtaSynced',
  'rtaSyncedAt',
  'rtaSyncStatus',
  'rtaSyncError',
  'rtaLastAttemptAt',
  'rtaSyncAttempts',
]);

/**
 * Recursively converts Firestore values (Timestamps, Dates, nested objects/arrays)
 * into JSON-safe primitives for outbound API payloads.
 */
export function serializeFirestoreValue(val: unknown): unknown {
  if (val === null || val === undefined) {
    return val;
  }

  if (val instanceof Date) {
    return val.toISOString();
  }

  if (typeof val === 'object') {
    const obj = val as Record<string, unknown>;

    if (typeof obj.toDate === 'function') {
      const converted = (obj as { toDate: () => Date }).toDate();
      return converted instanceof Date ? converted.toISOString() : converted;
    }

    if (
      typeof obj._seconds === 'number' &&
      (typeof obj._nanoseconds === 'number' || obj._nanoseconds === undefined) &&
      Object.keys(obj).every((k) => k === '_seconds' || k === '_nanoseconds')
    ) {
      const ms = obj._seconds * 1000 + Math.floor((obj._nanoseconds ?? 0) / 1_000_000);
      return new Date(ms).toISOString();
    }

    if (Array.isArray(val)) {
      return val.map((item) => serializeFirestoreValue(item));
    }

    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(obj)) {
      if (nested !== undefined) {
        result[key] = serializeFirestoreValue(nested);
      }
    }
    return result;
  }

  return val;
}

/**
 * Returns true if the Firestore invoice document has not yet been synced to RTA.
 */
export function isInvoiceEligibleForRtaSync(data: Record<string, unknown> | undefined): boolean {
  if (!data) return false;
  if (data.rtaSynced === true) return false;
  if (typeof data.rtaSyncedAt === 'string' && data.rtaSyncedAt.trim().length > 0) return false;
  if (data.rtaSyncStatus === 'synced') return false;
  return true;
}

/**
 * Coerces numeric subcollection doc IDs to number (matching RTA API v2 expectations)
 * while preserving non-numeric IDs as trimmed strings.
 */
export function normalizeRtaDocumentId(docId: string): number | string {
  const trimmed = String(docId).trim();
  if (/^\d+$/.test(trimmed)) {
    const parsed = Number(trimmed);
    if (Number.isSafeInteger(parsed)) {
      return parsed;
    }
  }
  return trimmed;
}

/**
 * Builds the outbound RTA invoice payload containing `document_id` (from the
 * `invoices` subcollection document ID) plus all fields present on the document.
 */
export function buildRtaInvoicePayload(
  docId: string,
  data: Record<string, unknown>
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    document_id: normalizeRtaDocumentId(docId),
  };

  for (const [key, value] of Object.entries(data || {})) {
    if (INTERNAL_RTA_SYNC_FIELDS.has(key) || key === 'document_id') {
      continue;
    }
    if (value !== undefined) {
      payload[key] = serializeFirestoreValue(value);
    }
  }

  return payload;
}
