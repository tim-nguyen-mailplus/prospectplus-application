export interface CampaignAudienceFilters {
  customerCampaign?: string;
  salesRepAssigned?: string;
  dialerAssigned?: string;
  franchisee?: string;
  marketingList?: string;
  selectedFranchisees?: string[];
  state?: string;
  leadStatus?: string;
  excludedFranchisees?: string[];
  excludedCustomers?: string[];
  userSelectionMode?: 'all_staff' | 'individual';
  selectedUserIds?: string[];
  excludedUserIds?: string[];
}

/**
 * Returns true if a franchisee document matches any entry in `excludedFranchisees`
 * (by docId, internalId, franchiseeId, or case-insensitive name).
 */
export function isFranchiseeExcluded(
  docId: string,
  docData: Record<string, any> | undefined,
  excludedFranchisees?: string[]
): boolean {
  if (!excludedFranchisees || excludedFranchisees.length === 0) return false;

  const cleanDocId = String(docId || '').trim();
  const docName = String(docData?.name || '').toLowerCase().trim();
  const internalId = docData?.internalId ? String(docData.internalId).trim() : '';
  const franchiseeId = docData?.franchiseeId ? String(docData.franchiseeId).trim() : '';

  return excludedFranchisees.some((entry) => {
    const trimmed = String(entry || '').trim();
    if (!trimmed) return false;
    const lower = trimmed.toLowerCase();
    return (
      trimmed === cleanDocId ||
      (internalId !== '' && trimmed === internalId) ||
      (franchiseeId !== '' && trimmed === franchiseeId) ||
      (docName !== '' && lower === docName)
    );
  });
}

/**
 * Returns true if a lead or company document should be excluded based on
 * `filters.excludedCustomers` (matching document ID) or `filters.excludedFranchisees`
 * (matching the record's assigned franchisee name or ID).
 */
export function isLeadOrCompanyExcluded(
  docId: string,
  docData: Record<string, any> | undefined,
  filters: Pick<CampaignAudienceFilters, 'excludedCustomers' | 'excludedFranchisees'> | undefined,
  idToNameMap: Record<string, string> = {},
  nameToIdsMap: Record<string, string[]> = {}
): boolean {
  if (!filters) return false;

  // 1. Direct customer/lead document exclusion
  if (filters.excludedCustomers && filters.excludedCustomers.length > 0) {
    const cleanDocId = String(docId || '').trim();
    if (cleanDocId && filters.excludedCustomers.includes(cleanDocId)) {
      return true;
    }
  }

  // 2. Franchisee territory exclusion for leads/companies
  if (filters.excludedFranchisees && filters.excludedFranchisees.length > 0) {
    const leadFran = String(docData?.franchisee || docData?.franchiseeName || '').trim();
    if (!leadFran) return false;

    const leadFranLower = leadFran.toLowerCase();
    const leadFranName = (idToNameMap[leadFran] || leadFran).trim();
    const leadFranNameLower = leadFranName.toLowerCase();

    return filters.excludedFranchisees.some((entry) => {
      const trimmed = String(entry || '').trim();
      if (!trimmed) return false;
      const lower = trimmed.toLowerCase();
      const entryIds = nameToIdsMap[trimmed] || [];

      return (
        leadFranLower === lower ||
        leadFranNameLower === lower ||
        entryIds.includes(leadFran)
      );
    });
  }

  return false;
}

/**
 * Returns true if a `users` document represents an active internal staff user
 * (not disabled, has an email address, and is not exclusively a Franchisee account).
 */
export function isStaffUser(userData: Record<string, any> | undefined): boolean {
  if (!userData || userData.disabled === true) return false;

  const email = String(userData.email || '').trim();
  if (!email || !email.includes('@')) return false;

  const assignedRoles: string[] = Array.isArray(userData.assignedRoles)
    ? userData.assignedRoles.map((r: any) => String(r || '').trim().toLowerCase()).filter(Boolean)
    : [];
  const activeRole = String(userData.activeRole || userData.role || '').trim().toLowerCase();

  const hasNonFranchiseeRole = assignedRoles.some((r) => r !== 'franchisee');
  if (hasNonFranchiseeRole) return true;

  if (activeRole === 'franchisee') return false;
  if (assignedRoles.length > 0 && assignedRoles.every((r) => r === 'franchisee')) return false;

  return true;
}

/**
 * Resolves a human-readable display name for a staff user document.
 */
export function getStaffUserDisplayName(
  userData: Record<string, any> | undefined,
  fallbackEmail?: string
): string {
  if (!userData) return fallbackEmail || 'Staff Member';
  const fullName = `${userData.firstName || ''} ${userData.lastName || ''}`.trim();
  return (
    String(userData.displayName || '').trim() ||
    fullName ||
    String(userData.name || '').trim() ||
    String(userData.email || '').trim() ||
    fallbackEmail ||
    'Staff Member'
  );
}

/**
 * Returns true if a staff user document matches the campaign's `users` audience filters
 * (`all_staff` vs `individual`, plus `excludedUserIds`).
 */
export function isStaffUserMatched(
  docId: string,
  userData: Record<string, any> | undefined,
  filters?: Pick<CampaignAudienceFilters, 'userSelectionMode' | 'selectedUserIds' | 'excludedUserIds'>
): boolean {
  if (!isStaffUser(userData)) return false;

  const cleanDocId = String(docId || '').trim();
  const emailLower = String(userData?.email || '').trim().toLowerCase();

  if (filters?.excludedUserIds && filters.excludedUserIds.length > 0) {
    const isExcluded = filters.excludedUserIds.some((entry) => {
      const trimmed = String(entry || '').trim();
      if (!trimmed) return false;
      return trimmed === cleanDocId || trimmed.toLowerCase() === emailLower;
    });
    if (isExcluded) return false;
  }

  if (filters?.userSelectionMode === 'individual') {
    const selected = filters.selectedUserIds || [];
    if (selected.length === 0) return false;
    return selected.some((entry) => {
      const trimmed = String(entry || '').trim();
      if (!trimmed) return false;
      return trimmed === cleanDocId || trimmed.toLowerCase() === emailLower;
    });
  }

  return true;
}
