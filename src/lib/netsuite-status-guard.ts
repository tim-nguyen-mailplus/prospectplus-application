const SIGNED_STATUS_SET = new Set([
  'signed',
  'won',
  'signed customer',
  'customer - signed',
  'customer-signed',
]);

const QUOTE_STATUS_SET = new Set([
  'quote sent',
  'quote accepted',
  'scf sent',
  'scf accepted',
]);

const LOST_STATUS_SET = new Set([
  'lost',
  'lost customer',
  'customer lost',
  'customer - lost',
  'customer-lost',
]);

function normalizeStatus(val: unknown): string {
  return typeof val === 'string' ? val.trim().toLowerCase() : '';
}

/**
 * Returns true if the given status string represents `LocalMile Pending`
 * (including NetSuite prefixes such as `Customer - LocalMile Pending`).
 */
export function isLocalMilePendingStatus(status: unknown): boolean {
  const norm = normalizeStatus(status);
  return (
    norm === 'localmile pending' ||
    norm === 'customer - localmile pending' ||
    norm === 'customer-localmile pending'
  );
}

/**
 * Returns true if the record is already signed in ProspectPlus
 * (either `companies/{id}` exists and is not lost, or status/customerStatus is Signed/Won).
 */
export function isRecordAlreadySigned(
  existingData: Record<string, any> | null | undefined,
  companyExists = false
): boolean {
  const statusNorm = normalizeStatus(existingData?.status);
  const customerStatusNorm = normalizeStatus(existingData?.customerStatus);
  const nsStatusNorm = normalizeStatus(existingData?.netsuiteLeadStatus);

  const isLost =
    LOST_STATUS_SET.has(statusNorm) ||
    LOST_STATUS_SET.has(customerStatusNorm) ||
    statusNorm.includes('lost') ||
    customerStatusNorm.includes('lost');

  if (isLost) {
    return false;
  }

  if (companyExists) {
    return true;
  }

  return (
    SIGNED_STATUS_SET.has(statusNorm) ||
    SIGNED_STATUS_SET.has(customerStatusNorm) ||
    SIGNED_STATUS_SET.has(nsStatusNorm) ||
    Boolean(existingData?.signedUpAt)
  );
}

/**
 * Returns true if the record's current status (`Quote Sent`, `Quote Accepted`,
 * `Signed`, `Won`, etc.) must not be overwritten by `LocalMile Pending`.
 */
export function isProtectedFromLocalMilePending(
  existingData: Record<string, any> | null | undefined,
  companyExists = false
): boolean {
  if (isRecordAlreadySigned(existingData, companyExists)) {
    return true;
  }

  const statusNorm = normalizeStatus(existingData?.status);
  const customerStatusNorm = normalizeStatus(existingData?.customerStatus);

  return QUOTE_STATUS_SET.has(statusNorm) || QUOTE_STATUS_SET.has(customerStatusNorm);
}

/**
 * Strips `LocalMile Pending` status/bucket fields from an incoming sync payload
 * when the existing record is already in `Quote Sent`, `Quote Accepted`, or `Signed`/`Won`.
 */
export function guardAgainstLocalMilePendingOverwrite(
  updateData: Record<string, any>,
  existingData: Record<string, any> | null | undefined,
  companyExists = false
): { prevented: boolean; preservedStatus: string } {
  const preservedStatus = String(
    existingData?.customerStatus || existingData?.status || (companyExists ? 'Signed' : '')
  ).trim();

  if (!isProtectedFromLocalMilePending(existingData, companyExists)) {
    return { prevented: false, preservedStatus };
  }

  const incomingTargetsLocalMilePending =
    isLocalMilePendingStatus(updateData.customerStatus) ||
    isLocalMilePendingStatus(updateData.status) ||
    isLocalMilePendingStatus(updateData.netsuiteLeadStatus);

  if (!incomingTargetsLocalMilePending) {
    return { prevented: false, preservedStatus };
  }

  if (isLocalMilePendingStatus(updateData.customerStatus)) {
    delete updateData.customerStatus;
  }
  if (isLocalMilePendingStatus(updateData.status)) {
    delete updateData.status;
  }
  if (isLocalMilePendingStatus(updateData.netsuiteLeadStatus)) {
    delete updateData.netsuiteLeadStatus;
  }

  return { prevented: true, preservedStatus };
}

export const PROTECTED_CANCELLATION_FIELDS = [
  'cancellationReason',
  'cancellationReasonId',
  'cancellationTheme',
  'cancellationThemeId',
  'cancellationCategory',
  'cancellationWhy',
  'cancellationWhyId',
  'cancellationDate',
  'cancellationdate',
  'trueServiceCancellationDate',
  'cancellationNotes',
  'cancellationType',
  'cancelledByFranchisee',
  'isFranchiseeCancelled',
  'cancellationProcessedAt',
  'cancellationProcessedBy',
  'serviceCancelledOnDate',
  'serviceCancelledBy',
  'scheduledCancellation',
  'cancellationRequested',
  'statusReason',
] as const;

function getExistingCancellationReason(existingData: Record<string, any> | null | undefined): string {
  if (!existingData) return '';
  const directReason = typeof existingData.cancellationReason === 'string' ? existingData.cancellationReason.trim() : '';
  const schedReason = typeof existingData.scheduledCancellation?.cancellationReason === 'string'
    ? existingData.scheduledCancellation.cancellationReason.trim()
    : '';
  return directReason || schedReason;
}

/**
 * Returns true if the record already has a ProspectPlus cancellation reason
 * (or cancellationReasonId) recorded.
 */
export function hasExistingCancellationReason(
  existingData: Record<string, any> | null | undefined
): boolean {
  if (!existingData) return false;
  const reason = getExistingCancellationReason(existingData);
  const normReason = reason.toLowerCase();
  if (reason && normReason !== 'pending cs review / unspecified') {
    return true;
  }
  const directReasonId = String(existingData.cancellationReasonId || '').trim();
  const schedReasonId = String(existingData.scheduledCancellation?.cancellationReasonId || '').trim();
  return Boolean(directReasonId || schedReasonId);
}

/**
 * Strips all cancellation fields (reason, theme, why/category, dates, notes, etc.)
 * from an incoming external API payload when ProspectPlus already has a cancellation reason.
 */
export function guardAgainstExternalCancellationOverwrite(
  updateData: Record<string, any>,
  existingData: Record<string, any> | null | undefined
): { prevented: boolean; strippedFields: string[]; preservedReason: string } {
  const preservedReason = getExistingCancellationReason(existingData);

  if (!hasExistingCancellationReason(existingData)) {
    return { prevented: false, strippedFields: [], preservedReason };
  }

  const strippedFields: string[] = [];
  for (const field of PROTECTED_CANCELLATION_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(updateData, field)) {
      strippedFields.push(field);
      delete updateData[field];
    }
  }

  return {
    prevented: strippedFields.length > 0,
    strippedFields,
    preservedReason,
  };
}

function isLostStatusValue(val: unknown): boolean {
  const norm = normalizeStatus(val);
  return Boolean(norm && (LOST_STATUS_SET.has(norm) || norm.includes('lost')));
}

/**
 * Prevents external NetSuite/API sync payloads from reverting an already-cancelled
 * (`Lost` / `Lost Customer`) record back to `Signed`, `Won`, `Customer - Signed`, etc.
 */
export function guardAgainstLostCustomerStatusOverwrite(
  updateData: Record<string, any>,
  existingData: Record<string, any> | null | undefined
): { prevented: boolean; strippedFields: string[]; preservedStatus: string } {
  const existingIsLost =
    isLostStatusValue(existingData?.customerStatus) ||
    isLostStatusValue(existingData?.status);

  const preservedStatus = String(
    existingData?.customerStatus || existingData?.status || ''
  ).trim();

  if (!existingIsLost) {
    return { prevented: false, strippedFields: [], preservedStatus };
  }

  const strippedFields: string[] = [];
  for (const field of ['customerStatus', 'status', 'netsuiteLeadStatus'] as const) {
    if (
      Object.prototype.hasOwnProperty.call(updateData, field) &&
      updateData[field] !== undefined &&
      !isLostStatusValue(updateData[field])
    ) {
      strippedFields.push(field);
      delete updateData[field];
    }
  }

  return {
    prevented: strippedFields.length > 0,
    strippedFields,
    preservedStatus,
  };
}

const DEFAULT_SERVICE_CHANGE_PROTECTION_DAYS = 45;

function normalizeServiceForGuard(s: any): { rate: number; freq: string } {
  const rate = Number(s?.rate ?? 0);
  const rawFreq = s?.frequency;
  const freq = Array.isArray(rawFreq)
    ? [...rawFreq].map((d) => String(d).trim().toLowerCase()).filter(Boolean).sort().join(',')
    : String(rawFreq || '').trim().toLowerCase();
  return {
    rate: Number.isFinite(rate) ? Math.round(rate * 100) / 100 : 0,
    freq,
  };
}

function doServiceRatesAndFreqsMatch(a: unknown, b: unknown): boolean {
  if (!Array.isArray(a) || !Array.isArray(b)) return false;
  if (a.length !== b.length) return false;
  const sortFn = (x: { rate: number; freq: string }, y: { rate: number; freq: string }) =>
    x.rate - y.rate || x.freq.localeCompare(y.freq);
  const normA = a.map(normalizeServiceForGuard).sort(sortFn);
  const normB = b.map(normalizeServiceForGuard).sort(sortFn);
  return JSON.stringify(normA) === JSON.stringify(normB);
}

/**
 * Prevents external NetSuite/API sync payloads from overwriting `services` (and MRR)
 * when a ProspectPlus service change was recently promoted or applied (`lastServiceChangeDate`
 * or `serviceHistory[0].replacedAt` within `protectionWindowDays`), unless `force` is true
 * or the incoming services already match the live services' rates & frequencies.
 */
export function guardAgainstRecentServiceChangeOverwrite(
  incomingServices: unknown,
  existingData: Record<string, any> | null | undefined,
  options?: {
    force?: boolean;
    nowMs?: number;
    protectionWindowDays?: number;
  }
): {
  prevented: boolean;
  reason: string;
  lastServiceChangeDate: string | null;
  matchesArchivedHistory: boolean;
} {
  if (options?.force) {
    return {
      prevented: false,
      reason: 'force=true',
      lastServiceChangeDate: null,
      matchesArchivedHistory: false,
    };
  }

  if (!existingData || !Array.isArray(existingData.services) || existingData.services.length === 0) {
    return {
      prevented: false,
      reason: 'no_existing_services',
      lastServiceChangeDate: null,
      matchesArchivedHistory: false,
    };
  }

  if (!Array.isArray(incomingServices)) {
    return {
      prevented: false,
      reason: 'no_incoming_services',
      lastServiceChangeDate: null,
      matchesArchivedHistory: false,
    };
  }

  const rawChangeDate =
    existingData.lastServiceChangeDate ||
    existingData.serviceHistory?.[0]?.replacedAt ||
    null;

  if (!rawChangeDate) {
    return {
      prevented: false,
      reason: 'no_last_service_change_date',
      lastServiceChangeDate: null,
      matchesArchivedHistory: false,
    };
  }

  const changeMs = Date.parse(String(rawChangeDate));
  if (Number.isNaN(changeMs)) {
    return {
      prevented: false,
      reason: 'invalid_last_service_change_date',
      lastServiceChangeDate: String(rawChangeDate),
      matchesArchivedHistory: false,
    };
  }

  const nowMs = options?.nowMs ?? Date.now();
  const windowDays = options?.protectionWindowDays ?? DEFAULT_SERVICE_CHANGE_PROTECTION_DAYS;
  const windowMs = windowDays * 24 * 60 * 60 * 1000;

  if (nowMs - changeMs > windowMs) {
    return {
      prevented: false,
      reason: 'outside_protection_window',
      lastServiceChangeDate: String(rawChangeDate),
      matchesArchivedHistory: false,
    };
  }

  // If incoming services already match the live services (rates & frequencies), allow harmless sync.
  if (doServiceRatesAndFreqsMatch(incomingServices, existingData.services)) {
    return {
      prevented: false,
      reason: 'matches_live_services',
      lastServiceChangeDate: String(rawChangeDate),
      matchesArchivedHistory: false,
    };
  }

  const history = Array.isArray(existingData.serviceHistory) ? existingData.serviceHistory : [];
  const matchesArchivedHistory = history.some(
    (entry: any) => Array.isArray(entry?.services) && doServiceRatesAndFreqsMatch(incomingServices, entry.services)
  );

  return {
    prevented: true,
    reason: matchesArchivedHistory
      ? `Incoming services match archived serviceHistory while lastServiceChangeDate (${rawChangeDate}) is within ${windowDays}d`
      : `Incoming services differ from live services promoted/changed at ${rawChangeDate} (within ${windowDays}d protection window)`,
    lastServiceChangeDate: String(rawChangeDate),
    matchesArchivedHistory,
  };
}

export const PROTECTED_ACCOUNT_MANAGER_FIELDS = [
  'accountManagerAssigned',
  'salesRepAssigned',
  'accountManagerUid',
  'assignedTo',
  'accountManagerEmail',
  'accountManagerCalendly',
  'salesRepAssignedCalendlyLink',
  'salesRep',
] as const;

const PLACEHOLDER_AM_VALUES = new Set([
  '',
  'unassigned',
  'none',
  'n/a',
  'null',
  'undefined',
  'unknown',
  'tbd',
]);

function normalizeAmValue(val: unknown): string {
  return typeof val === 'string' ? val.trim().toLowerCase() : '';
}

export function hasAssignedAccountManager(
  existingData: Record<string, any> | null | undefined
): boolean {
  if (!existingData) return false;
  const norm = normalizeAmValue(existingData.accountManagerAssigned);
  return norm.length > 0 && !PLACEHOLDER_AM_VALUES.has(norm);
}

/**
 * Prevents external NetSuite/API sync payloads from overwriting an already-assigned
 * Account Manager (`accountManagerAssigned`, `salesRepAssigned`, `accountManagerUid`,
 * `assignedTo`, etc.) unless `force` is true or the record is currently unassigned.
 */
export function guardAgainstAccountManagerOverwrite(
  updateData: Record<string, any>,
  existingData: Record<string, any> | null | undefined,
  options?: { force?: boolean }
): {
  prevented: boolean;
  strippedFields: string[];
  preservedAccountManager: string;
} {
  const preservedAccountManager = String(
    existingData?.accountManagerAssigned || ''
  ).trim();

  if (options?.force || !hasAssignedAccountManager(existingData)) {
    return {
      prevented: false,
      strippedFields: [],
      preservedAccountManager,
    };
  }

  const existingAmNorm = normalizeAmValue(existingData?.accountManagerAssigned);
  const existingUidNorm = normalizeAmValue(existingData?.accountManagerUid);
  const existingAssignedToNorm = normalizeAmValue(existingData?.assignedTo);

  const hasConflictingAm =
    (Object.prototype.hasOwnProperty.call(updateData, 'accountManagerAssigned') &&
      normalizeAmValue(updateData.accountManagerAssigned) !== existingAmNorm) ||
    (Object.prototype.hasOwnProperty.call(updateData, 'salesRepAssigned') &&
      normalizeAmValue(updateData.salesRepAssigned) !== existingAmNorm) ||
    (Object.prototype.hasOwnProperty.call(updateData, 'salesRep') &&
      normalizeAmValue(updateData.salesRep) !== existingAmNorm) ||
    (Object.prototype.hasOwnProperty.call(updateData, 'accountManagerUid') &&
      existingUidNorm.length > 0 &&
      normalizeAmValue(updateData.accountManagerUid) !== existingUidNorm) ||
    (Object.prototype.hasOwnProperty.call(updateData, 'assignedTo') &&
      existingAssignedToNorm.length > 0 &&
      normalizeAmValue(updateData.assignedTo) !== existingAssignedToNorm);

  if (!hasConflictingAm) {
    return {
      prevented: false,
      strippedFields: [],
      preservedAccountManager,
    };
  }

  const strippedFields: string[] = [];
  for (const field of PROTECTED_ACCOUNT_MANAGER_FIELDS) {
    if (Object.prototype.hasOwnProperty.call(updateData, field)) {
      delete updateData[field];
      strippedFields.push(field);
    }
  }

  return {
    prevented: strippedFields.length > 0,
    strippedFields,
    preservedAccountManager,
  };
}
