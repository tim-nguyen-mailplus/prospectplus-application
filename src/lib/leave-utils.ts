import { UserProfile } from './types';

/**
 * Returns today's date formatted as YYYY-MM-DD in the Australia/Sydney timezone.
 */
export function getAestDateString(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
}

/**
 * Checks if a user's leave has expired (i.e. endDate is in the past).
 */
export function hasLeaveEnded(leaveProfile?: UserProfile['leaveProfile']): boolean {
  if (!leaveProfile || !leaveProfile.isOnLeave || !leaveProfile.endDate) {
    return false;
  }
  const todayStr = getAestDateString();
  return todayStr > leaveProfile.endDate;
}

/**
 * Determines if a user (Account Manager) is currently on leave based on their leave profile
 * and the current date (checking against startDate and endDate if provided).
 */
export function isAmActivelyOnLeave(user: UserProfile): boolean {
  if (!user.leaveProfile || !user.leaveProfile.isOnLeave) {
    return false;
  }

  const { startDate, endDate } = user.leaveProfile;
  const todayStr = getAestDateString();

  if (endDate) {
    // If today is strictly greater than endDate, leave is over
    if (todayStr > endDate) {
      return false;
    }
  }

  if (startDate) {
    // If today is strictly less than startDate, leave hasn't started
    if (todayStr < startDate) {
      return false;
    }
  }

  // If it falls within the date range, or no dates are specified but isOnLeave is true
  return true;
}

/**
 * Determines if a lead can be assigned to this Account Manager.
 * Returns false if the AM is actively on leave and has "stopAssignment" enabled.
 */
export function canAssignToAm(user: UserProfile): boolean {
  if (isAmActivelyOnLeave(user) && user.leaveProfile?.stopAssignment) {
    return false;
  }
  return true;
}

export interface AmCandidate {
  id: string;
  data: UserProfile;
}

export interface ResolvedAmResult {
  id: string;
  data: UserProfile;
  usedBackup: boolean;
  originalName?: string;
}

/**
 * Returns a consistent display name for a UserProfile.
 */
export function getUserDisplayName(user: Partial<UserProfile>): string {
  return (
    user.displayName ||
    [user.firstName, user.lastName].filter(Boolean).join(' ') ||
    ''
  ).trim();
}

/**
 * Resolves an Account Manager candidate, redirecting to their configured Backup AM
 * if the target AM is actively on leave with stopAssignment enabled.
 * Returns null if the target AM cannot be assigned and no available backup exists.
 */
export function resolveAmWithBackup(
  targetAm: AmCandidate,
  allAms: AmCandidate[]
): ResolvedAmResult | null {
  if (canAssignToAm(targetAm.data)) {
    return { ...targetAm, usedBackup: false };
  }

  const backupName = targetAm.data.leaveProfile?.backupAmName?.trim();
  if (backupName) {
    const normalizedBackup = backupName.toLowerCase();
    const backupCandidate = allAms.find(
      (u) => getUserDisplayName(u.data).toLowerCase() === normalizedBackup
    );
    if (backupCandidate && canAssignToAm(backupCandidate.data)) {
      return {
        ...backupCandidate,
        usedBackup: true,
        originalName: getUserDisplayName(targetAm.data) || targetAm.id,
      };
    }
  }

  return null;
}

/**
 * Option A assignment: picks randomly from the full AM pool (including AMs on leave)
 * so an on-leave AM's share is redirected to their Backup AM when available,
 * falling back to any other available AM if no backup is available.
 */
export function selectAmWithOptionA(
  poolAms: AmCandidate[],
  backupLookupPool: AmCandidate[] = poolAms
): ResolvedAmResult | null {
  if (poolAms.length === 0) return null;

  const picked = poolAms[Math.floor(Math.random() * poolAms.length)];
  const resolved = resolveAmWithBackup(picked, backupLookupPool);
  if (resolved) return resolved;

  const available = poolAms.filter((u) => canAssignToAm(u.data));
  if (available.length > 0) {
    const fallback = available[Math.floor(Math.random() * available.length)];
    return { ...fallback, usedBackup: false };
  }

  return null;
}

