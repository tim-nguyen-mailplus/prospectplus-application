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
