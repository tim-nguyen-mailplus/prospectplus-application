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
