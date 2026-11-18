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
