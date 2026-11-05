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
  createdAt: string;
  updatedAt: string;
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
