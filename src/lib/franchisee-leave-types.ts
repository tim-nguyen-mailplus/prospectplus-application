export type FranchiseeLeaveStatus = 'Upcoming' | 'Active' | 'Completed' | 'Cancelled';

export type CoverageShiftScope =
  | 'Full Coverage (AM & PM)'
  | 'AM Shift Only'
  | 'PM Shift Only'
  | 'Specific Runs / Suburbs';

export type CustomerNotificationMethod =
  | 'Email'
  | 'Phone / SMS'
  | 'In-Person on Run'
  | 'Multiple Channels (Email, SMS & In-Person)'
  | 'Other';

export interface CoveringOperatorDetail {
  id: string;
  sourceType: 'existing_operator' | 'relief_driver';
  operatorInternalId?: string;
  name: string;
  phone: string;
  email?: string;
  roleOrRelationship?: string;
  shiftScope: CoverageShiftScope;
  coverageNotes?: string;
}

export interface OperatorLeaveCoverage {
  id: string;
  operatorId?: string; // internalId from Operator collection (or 'franchisee_owner' or 'custom')
  operatorName: string; // e.g. "Dave Smith" or "John Doe (Franchisee Owner)"
  operatorPhone?: string;
  operatorEmail?: string;
  isOwner?: boolean;
  roleOrTitle?: string;

  // Relief driver coverage for this operator
  hasReliefDriver: boolean;
  reliefDriverName?: string;
  reliefDriverPhone?: string;
  reliefDriverEmail?: string;
  shiftScope: CoverageShiftScope;
  coverageNotes?: string;
  noReliefPlan?: string;
}

export interface FranchiseeLeaveEntry {
  id: string;
  franchiseeId: string;
  franchiseeName: string;
  submittedByUid: string;
  submittedByName: string;
  submittedByEmail: string;
  startDate: string; // YYYY-MM-DD
  endDate: string;   // YYYY-MM-DD
  totalCalendarDays: number;
  totalBusinessDays: number;
  leaveType?: string;
  operatorsOnLeave?: OperatorLeaveCoverage[];
  hasOperatorCovering: boolean;
  coveringOperators: CoveringOperatorDetail[];
  noCoveragePlan?: string;
  customersInformed: boolean;
  customerNotificationMethod?: CustomerNotificationMethod | string;
  plannedNotificationDate?: string;
  needsHeadOfficeAssistance?: boolean;
  customerNotificationNotes?: string;
  emergencyContactPhone?: string;
  handoverNotes?: string;
  status: FranchiseeLeaveStatus;
  // Public holiday detection and additional leave confirmation
  isOnlyPublicHolidays?: boolean;
  hasPublicHolidays?: boolean;
  franchiseeState?: string;
  detectedPublicHolidays?: string[];
  isTakingAdditionalLeave?: boolean;
  additionalLeaveConfirmed?: boolean;
  additionalLeaveNotes?: string;
  publicHolidayWarningAcknowledged?: boolean;
  publicHolidayWarningPrompt?: string;
  publicHolidayWarningAnswer?: 'Yes' | 'No' | string;
  createdAt: string;
  updatedAt: string;
}

export type FranchiseeNoLeaveStatus = 'active' | 'expired' | 'superseded' | 'archived';

export interface FranchiseeLeaveCycle {
  id: string; // e.g. "xmas_2026_2027"
  name: string; // e.g. "Christmas & New Year Break 2026–2027"
  startDate: string; // "2026-12-21"
  endDate: string; // "2027-01-10"
  validUntil: string; // "2027-01-15T23:59:59Z"
  isActive: boolean; // currently the active default cycle for new notices & declarations
  isAnnualHoliday?: boolean;
  description?: string;
  createdAt: string;
  updatedAt: string;
}

export interface FranchiseeNoLeaveRecord {
  id: string;
  franchiseeId: string;
  franchiseeName: string;
  confirmedByUid: string;
  confirmedByName: string;
  confirmedByEmail: string;
  confirmedAt: string; // ISO string
  periodKey: string; // e.g. "xmas_2026_2027" or "general_2026"
  periodName: string; // e.g. "Christmas & New Year Break 2026–2027"
  validUntil?: string; // ISO date string when this declaration auto-expires
  status: FranchiseeNoLeaveStatus;
  supersededByEntryId?: string; // if franchisee subsequently registered leave
  notes?: string;
  source: 'email_button' | 'portal_button' | 'admin_manual';
  createdAt: string;
  updatedAt: string;
}

/**
 * Generates the default Christmas / New Year cycle for the specified reference year.
 */
export function getDefaultChristmasCycle(year?: number): FranchiseeLeaveCycle {
  const currentYear = year || new Date().getFullYear();
  const nextYear = currentYear + 1;
  return {
    id: `xmas_${currentYear}_${nextYear}`,
    name: `Christmas & New Year Break ${currentYear}–${nextYear}`,
    startDate: `${currentYear}-12-21`,
    endDate: `${nextYear}-01-10`,
    validUntil: `${nextYear}-01-15T23:59:59Z`,
    isActive: true,
    isAnnualHoliday: true,
    description: `Annual Christmas and New Year operational shutdown and relief coverage period (${currentYear}–${nextYear}).`,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Resolves the effective status of a no-leave declaration taking into account validity expiration.
 */
export function resolveNoLeaveRecordStatus(
  record: Partial<FranchiseeNoLeaveRecord>
): FranchiseeNoLeaveStatus {
  if (record.status === 'superseded') return 'superseded';
  if (record.status === 'archived') return 'archived';
  if (record.validUntil) {
    const expires = new Date(record.validUntil).getTime();
    if (!isNaN(expires) && expires < Date.now()) {
      return 'expired';
    }
  }
  return record.status || 'active';
}

/**
 * Returns today's YYYY-MM-DD string in Australia/Sydney timezone.
 */
export function getSydneyTodayString(): string {
  try {
    return new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

/**
 * Resolves the effective status of a leave entry based on startDate and endDate
 * unless it has been explicitly cancelled.
 */
export function resolveLeaveEntryStatus(
  startDate: string,
  endDate: string,
  storedStatus?: string
): FranchiseeLeaveStatus {
  if (storedStatus === 'Cancelled') {
    return 'Cancelled';
  }
  const today = getSydneyTodayString();
  if (!startDate || !endDate) {
    return 'Upcoming';
  }
  if (today < startDate) {
    return 'Upcoming';
  }
  if (today >= startDate && today <= endDate) {
    return 'Active';
  }
  return 'Completed';
}

/**
 * Calculates inclusive calendar days and business days (Mon-Fri) between two YYYY-MM-DD dates.
 */
export function calculateLeaveDuration(
  startDate: string,
  endDate: string
): { calendarDays: number; businessDays: number } {
  if (!startDate || !endDate || endDate < startDate) {
    return { calendarDays: 0, businessDays: 0 };
  }
  const startParts = startDate.split('-').map(Number);
  const endParts = endDate.split('-').map(Number);
  if (startParts.length !== 3 || endParts.length !== 3) {
    return { calendarDays: 0, businessDays: 0 };
  }

  const start = new Date(Date.UTC(startParts[0], startParts[1] - 1, startParts[2]));
  const end = new Date(Date.UTC(endParts[0], endParts[1] - 1, endParts[2]));
  if (isNaN(start.getTime()) || isNaN(end.getTime()) || end < start) {
    return { calendarDays: 0, businessDays: 0 };
  }

  let calendarDays = 0;
  let businessDays = 0;
  const cursor = new Date(start.getTime());

  while (cursor <= end && calendarDays < 366) {
    calendarDays += 1;
    const dayOfWeek = cursor.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      businessDays += 1;
    }
    cursor.setUTCDate(cursor.getUTCDate() + 1);
  }

  return { calendarDays, businessDays };
}

/**
 * Formats a YYYY-MM-DD string into a readable Australian date (e.g., "12 Nov 2026").
 */
export function formatAusDateDisplay(dateStr?: string): string {
  if (!dateStr) return 'N/A';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3) return dateStr;
  const dt = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  if (isNaN(dt.getTime())) return dateStr;
  return dt.toLocaleDateString('en-AU', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

/**
 * Normalizes an array of OperatorLeaveCoverage items from raw data,
 * falling back to coveringOperators for legacy documents.
 */
export function normalizeOperatorsOnLeave(
  rawOperatorsOnLeave?: any[],
  rawCoveringOperators?: any[],
  defaultFranName?: string,
  hasOperatorCovering?: boolean,
  noCoveragePlan?: string
): OperatorLeaveCoverage[] {
  if (Array.isArray(rawOperatorsOnLeave) && rawOperatorsOnLeave.length > 0) {
    return rawOperatorsOnLeave.map((op: any, idx: number) => ({
      id: String(op.id || `op_leave_${Date.now()}_${idx}`),
      operatorId: op.operatorId ? String(op.operatorId) : undefined,
      operatorName: String(op.operatorName || 'Operator').trim(),
      operatorPhone: op.operatorPhone ? String(op.operatorPhone).trim() : '',
      operatorEmail: op.operatorEmail ? String(op.operatorEmail).trim() : '',
      isOwner: Boolean(op.isOwner),
      roleOrTitle: op.roleOrTitle ? String(op.roleOrTitle).trim() : '',
      hasReliefDriver: op.hasReliefDriver !== undefined ? Boolean(op.hasReliefDriver) : true,
      reliefDriverName: op.reliefDriverName ? String(op.reliefDriverName).trim() : '',
      reliefDriverPhone: op.reliefDriverPhone ? String(op.reliefDriverPhone).trim() : '',
      reliefDriverEmail: op.reliefDriverEmail ? String(op.reliefDriverEmail).trim() : '',
      shiftScope: op.shiftScope || 'Full Coverage (AM & PM)',
      coverageNotes: op.coverageNotes ? String(op.coverageNotes).trim() : '',
      noReliefPlan: op.noReliefPlan ? String(op.noReliefPlan).trim() : '',
    }));
  }

  // Fallback for legacy documents
  if (Array.isArray(rawCoveringOperators) && rawCoveringOperators.length > 0) {
    return rawCoveringOperators.map((cov: any, idx: number) => ({
      id: String(cov.id || `legacy_cov_${idx}`),
      operatorId: cov.operatorInternalId || 'franchisee_owner',
      operatorName: cov.operatorInternalId
        ? `Operator (ID: ${cov.operatorInternalId})`
        : `${defaultFranName || 'Franchisee'} Owner`,
      isOwner: !cov.operatorInternalId,
      roleOrTitle: cov.roleOrRelationship || 'Registered Operator',
      hasReliefDriver: true,
      reliefDriverName: String(cov.name || '').trim(),
      reliefDriverPhone: String(cov.phone || '').trim(),
      reliefDriverEmail: cov.email ? String(cov.email).trim() : '',
      shiftScope: cov.shiftScope || 'Full Coverage (AM & PM)',
      coverageNotes: cov.coverageNotes ? String(cov.coverageNotes).trim() : '',
      noReliefPlan: '',
    }));
  }

  return [
    {
      id: `op_leave_${Date.now()}_0`,
      operatorId: 'franchisee_owner',
      operatorName: `${defaultFranName || 'Franchisee'} Owner`,
      isOwner: true,
      roleOrTitle: 'Franchisee Owner',
      hasReliefDriver: Boolean(hasOperatorCovering),
      reliefDriverName: '',
      reliefDriverPhone: '',
      reliefDriverEmail: '',
      shiftScope: 'Full Coverage (AM & PM)',
      coverageNotes: '',
      noReliefPlan: noCoveragePlan || '',
    },
  ];
}

/**
 * Converts an array of OperatorLeaveCoverage items into legacy CoveringOperatorDetail items.
 */
export function operatorsOnLeaveToCoveringDetails(
  operatorsOnLeave: OperatorLeaveCoverage[]
): CoveringOperatorDetail[] {
  return operatorsOnLeave
    .filter((op) => op.hasReliefDriver && op.reliefDriverName && op.reliefDriverName.trim().length > 0)
    .map((op, idx) => ({
      id: `cov_${op.id || idx}`,
      sourceType: 'relief_driver',
      operatorInternalId: op.operatorId,
      name: op.reliefDriverName || '',
      phone: op.reliefDriverPhone || '',
      email: op.reliefDriverEmail || '',
      roleOrRelationship: `Relief Driver for ${op.operatorName}`,
      shiftScope: op.shiftScope || 'Full Coverage (AM & PM)',
      coverageNotes: op.coverageNotes || '',
    }));
}

/**
 * Computes the normalized lowercase set of franchisee identifiers (IDs and names)
 * that have already actioned a given leave cycle (either via a non-cancelled leave entry
 * overlapping the cycle window or an active Working As Normal declaration).
 */
export function getLeaveCycleActionedKeys(
  entries: FranchiseeLeaveEntry[],
  noLeaveRecords: FranchiseeNoLeaveRecord[],
  activeCycle: FranchiseeLeaveCycle | null | undefined
): Set<string> {
  const actionedKeys = new Set<string>();
  if (!activeCycle) return actionedKeys;

  entries.forEach((entry) => {
    if (entry.status === 'Cancelled') return;
    if (entry.endDate < activeCycle.startDate || entry.startDate > activeCycle.endDate) return;
    if (entry.franchiseeId) actionedKeys.add(String(entry.franchiseeId).trim().toLowerCase());
    if (entry.franchiseeName) actionedKeys.add(entry.franchiseeName.trim().toLowerCase());
  });

  noLeaveRecords.forEach((rec) => {
    if (rec.status !== 'active') return;
    const matchesCycle =
      rec.periodKey === activeCycle.id ||
      (rec.periodName && activeCycle.name && rec.periodName === activeCycle.name);
    if (!matchesCycle) return;
    if (rec.franchiseeId) actionedKeys.add(String(rec.franchiseeId).trim().toLowerCase());
    if (rec.franchiseeName) actionedKeys.add(rec.franchiseeName.trim().toLowerCase());
  });

  return actionedKeys;
}

/**
 * Returns true if the given active franchisee has not actioned the leave cycle.
 */
export function isFranchiseeUnactionedForCycle(
  fran: {
    id?: string;
    internalId?: string;
    prospectPlusId?: string;
    name?: string;
    status?: string;
    isArchived?: boolean;
  },
  actionedKeys: Set<string>
): boolean {
  const statusLower = String(fran.status || '').toLowerCase().trim();
  if (statusLower === 'inactive' || statusLower === 'archived' || fran.isArchived) {
    return false;
  }
  const keys = [fran.id, fran.internalId, fran.prospectPlusId, fran.name]
    .filter(Boolean)
    .map((v) => String(v).trim().toLowerCase());
  return !keys.some((k) => actionedKeys.has(k));
}
