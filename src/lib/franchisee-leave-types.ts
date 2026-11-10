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
