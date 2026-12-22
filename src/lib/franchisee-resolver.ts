import type { Franchisee, Lead } from '@/lib/types';

/**
 * Checks whether a given string is a raw NetSuite/database internal ID (e.g. "554481", "1836662")
 * rather than a human-readable franchisee territory name (e.g. "Acacia Ridge", "MailPlus Sydney").
 */
export function isFranchiseeIdString(val?: string | null): boolean {
  if (!val) return false;
  const trimmed = String(val).trim();
  if (!trimmed) return false;
  // Matches pure numeric IDs e.g. "554481" or numeric with leading/trailing spaces
  return /^\d+$/.test(trimmed);
}

// Global in-memory cache of ID -> Name mappings
const globalIdToNameMap = new Map<string, string>();
const globalNameToIdsMap = new Map<string, Set<string>>();

/**
 * Registers franchisee mappings into the global lookup cache.
 */
export function registerFranchiseesInCache(franchisees: Franchisee[]) {
  if (!Array.isArray(franchisees)) return;
  for (const f of franchisees) {
    if (!f || !f.name || isFranchiseeIdString(f.name)) continue;
    const cleanName = f.name.trim();
    const nameKey = cleanName.toLowerCase();

    if (!globalNameToIdsMap.has(nameKey)) {
      globalNameToIdsMap.set(nameKey, new Set<string>());
    }

    const registerId = (id?: string | null) => {
      if (!id) return;
      const cleanId = String(id).trim();
      if (!cleanId) return;
      globalIdToNameMap.set(cleanId.toLowerCase(), cleanName);
      globalIdToNameMap.set(cleanId, cleanName);
      globalNameToIdsMap.get(nameKey)!.add(cleanId.toLowerCase());
      globalNameToIdsMap.get(nameKey)!.add(cleanId);
    };

    registerId(f.internalId);
    registerId(f.id);
    registerId(f.prospectPlusId);
  }
}

/**
 * Resolves any franchisee identifier (which may be a raw ID like "554481" or a territory name)
 * to its human-readable Franchisee Name.
 */
export function resolveFranchiseeDisplayName(
  idOrName?: string | null,
  lead?: any,
  franchisees?: Franchisee[]
): string {
  if (!idOrName) {
    // If idOrName is missing, check if lead has franchiseeName
    if (lead?.franchiseeName && !isFranchiseeIdString(lead.franchiseeName)) {
      return String(lead.franchiseeName).trim();
    }
    return '';
  }

  const str = String(idOrName).trim();
  if (!str) return '';

  // If it's already a non-numeric name, return it cleanly
  if (!isFranchiseeIdString(str)) {
    return str;
  }

  // If it's numeric, check provided franchisees first
  if (franchisees && franchisees.length > 0) {
    const matched = franchisees.find(
      (f) =>
        f.name &&
        !isFranchiseeIdString(f.name) &&
        (String(f.internalId) === str || String(f.id) === str || String(f.prospectPlusId) === str)
    );
    if (matched?.name) return matched.name.trim();
  }

  // Check global cache
  const cachedName = globalIdToNameMap.get(str) || globalIdToNameMap.get(str.toLowerCase());
  if (cachedName) return cachedName;

  // Check if lead has franchiseeName
  if (lead?.franchiseeName && !isFranchiseeIdString(lead.franchiseeName)) {
    const leadName = String(lead.franchiseeName).trim();
    globalIdToNameMap.set(str, leadName);
    return leadName;
  }

  // Fallback
  return str;
}

/**
 * Builds bidirectional lookup maps and helpers from franchisees and leads.
 */
export function buildFranchiseeLookup(
  franchisees: Franchisee[] = [],
  leads: any[] = []
) {
  // Sync into global cache
  if (franchisees.length > 0) {
    registerFranchiseesInCache(franchisees);
  }

  const localIdToName = new Map<string, string>(globalIdToNameMap);
  const localNameToIds = new Map<string, Set<string>>();

  // Clone globalNameToIds
  globalNameToIdsMap.forEach((ids, name) => {
    localNameToIds.set(name, new Set(ids));
  });

  const register = (id?: string | null, name?: string | null) => {
    if (!id || !name) return;
    const cleanId = String(id).trim();
    const cleanName = String(name).trim();
    if (!cleanId || !cleanName || isFranchiseeIdString(cleanName)) return;

    localIdToName.set(cleanId.toLowerCase(), cleanName);
    localIdToName.set(cleanId, cleanName);
    globalIdToNameMap.set(cleanId.toLowerCase(), cleanName);
    globalIdToNameMap.set(cleanId, cleanName);

    const nameKey = cleanName.toLowerCase();
    if (!localNameToIds.has(nameKey)) {
      localNameToIds.set(nameKey, new Set<string>());
    }
    localNameToIds.get(nameKey)!.add(cleanId.toLowerCase());
    localNameToIds.get(nameKey)!.add(cleanId);
  };

  // 1. Register from franchisees list
  for (const f of franchisees) {
    if (f.name) {
      if (f.internalId) register(f.internalId, f.name);
      if (f.id) register(f.id, f.name);
      if (f.prospectPlusId) register(f.prospectPlusId, f.name);
    }
  }

  // 2. Correlate from leads that have both name and id populated
  for (const l of leads) {
    const rawF = l.franchisee;
    const rawName = l.franchiseeName || l.franchisee_name;
    const rawId = l.franchiseeInternalId || l.franchiseeId || l.franchisee_id;

    if (rawName && !isFranchiseeIdString(rawName)) {
      if (rawId) register(rawId, rawName);
      if (rawF && isFranchiseeIdString(rawF)) register(rawF, rawName);
    }
  }

  const resolveName = (idOrName?: string | null, lead?: any): string => {
    if (!idOrName) {
      if (lead?.franchiseeName && !isFranchiseeIdString(lead.franchiseeName)) {
        return String(lead.franchiseeName).trim();
      }
      return '';
    }
    const str = String(idOrName).trim();
    if (!isFranchiseeIdString(str)) return str;

    const hit = localIdToName.get(str) || localIdToName.get(str.toLowerCase());
    if (hit) return hit;

    if (lead?.franchiseeName && !isFranchiseeIdString(lead.franchiseeName)) {
      const name = String(lead.franchiseeName).trim();
      register(str, name);
      return name;
    }

    return str;
  };

  const matchesFilter = (lead: any, selectedFilters: string[]): boolean => {
    if (!selectedFilters || selectedFilters.length === 0) return true;
    if (selectedFilters.includes('all') || selectedFilters.includes('ALL')) return true;

    // Collect all candidate representations of the lead's franchisee
    const leadCandidates = new Set<string>();

    const addVal = (v: any) => {
      if (!v) return;
      const str = String(v).trim();
      if (!str) return;
      leadCandidates.add(str.toLowerCase());
      const resolved = resolveName(str, lead);
      if (resolved && !isFranchiseeIdString(resolved)) {
        leadCandidates.add(resolved.toLowerCase());
      }
    };

    addVal(lead.franchisee);
    addVal(lead.franchiseeName);
    addVal(lead.franchisee_name);
    addVal(lead.assignedFranchisee);
    addVal(lead.franchiseeInternalId);
    addVal(lead.franchiseeId);
    addVal(lead.franchisee_id);
    if (lead.address && typeof lead.address === 'object') {
      addVal(lead.address.franchisee);
    }

    for (const filterVal of selectedFilters) {
      const cleanFilter = String(filterVal).trim().toLowerCase();
      if (!cleanFilter) continue;

      // 1. Direct candidate match (case-insensitive)
      if (leadCandidates.has(cleanFilter)) return true;

      // 2. Filter might be a resolved name matching lead's ID
      const resolvedFilter = resolveName(filterVal).toLowerCase();
      if (leadCandidates.has(resolvedFilter)) return true;

      // 3. Filter might have associated IDs
      const associatedIds = localNameToIds.get(cleanFilter) || localNameToIds.get(resolvedFilter);
      if (associatedIds) {
        for (const id of associatedIds) {
          if (leadCandidates.has(id.toLowerCase())) return true;
        }
      }
    }

    return false;
  };

  return {
    idToName: localIdToName,
    nameToIds: localNameToIds,
    resolveName,
    matchesFilter,
  };
}

/**
 * Builds clean, alphabetical dropdown options for Franchisee selectors.
 * - Always uses human-readable territory names (NEVER raw numeric IDs like "554481").
 * - Merges canonical franchisees with any non-numeric franchisee names found in leads.
 * - Resolves any numeric IDs found in leads to their real names.
 * - Filters out unresolvable raw numbers so the user never sees numeric codes.
 */
export function buildFranchiseeFilterOptions(
  franchisees: Franchisee[] = [],
  leads: any[] = []
): { value: string; label: string }[] {
  const lookup = buildFranchiseeLookup(franchisees, leads);
  const namesSet = new Set<string>();

  // 1. Add canonical names from franchisees collection
  if (Array.isArray(franchisees)) {
    for (const f of franchisees) {
      if (f.name && !isFranchiseeIdString(f.name)) {
        namesSet.add(f.name.trim());
      }
    }
  }

  // 2. Add names from leads, resolving any IDs
  if (Array.isArray(leads)) {
    for (const l of leads) {
      const candidates = [
        l.franchisee,
        l.franchiseeName,
        l.franchisee_name,
        l.assignedFranchisee,
      ];
      for (const c of candidates) {
        if (!c) continue;
        const resolved = lookup.resolveName(c, l);
        // Only add if it's a real name and NOT a raw numeric ID
        if (resolved && !isFranchiseeIdString(resolved)) {
          namesSet.add(resolved.trim());
        }
      }
    }
  }

  return Array.from(namesSet)
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }))
    .map((name) => ({
      value: name,
      label: name,
    }));
}

export const MAILPLUS_CORPORATE_FRANCHISEE_ID = '435';
export const MAILPLUS_CORPORATE_FRANCHISEE_NAME = 'MailPlus Pty Ltd';

export function isMailPlusCorporateFranchisee(
  f: { id?: string; internalId?: string; name?: string } | null | undefined
): boolean {
  if (!f) return false;
  const id = String(f.id || '').trim();
  const internalId = String(f.internalId || '').trim();
  const name = String(f.name || '').trim().toLowerCase();
  return (
    id === MAILPLUS_CORPORATE_FRANCHISEE_ID ||
    internalId === MAILPLUS_CORPORATE_FRANCHISEE_ID ||
    name === 'mailplus pty ltd' ||
    name === 'mailplus pty. ltd' ||
    name === 'mailplus pty. ltd.'
  );
}

/**
 * Returns an alphabetically sorted franchisee list where MailPlus Pty Ltd (435)
 * is included only when `includeCorporate` is true (admins/superadmins), and
 * excluded otherwise.
 */
export function buildAssignableFranchisees<
  T extends { id?: string; internalId?: string; name?: string }
>(franchisees: T[], includeCorporate: boolean): T[] {
  const result = franchisees.filter((f) => !isMailPlusCorporateFranchisee(f));

  if (includeCorporate) {
    const existingCorporate = franchisees.find((f) => isMailPlusCorporateFranchisee(f));
    result.push(
      existingCorporate ??
        ({
          id: MAILPLUS_CORPORATE_FRANCHISEE_ID,
          internalId: MAILPLUS_CORPORATE_FRANCHISEE_ID,
          name: MAILPLUS_CORPORATE_FRANCHISEE_NAME,
        } as T)
    );
  }

  return result.sort((a, b) =>
    (a.name || '').localeCompare(b.name || '', undefined, {
      numeric: true,
      sensitivity: 'base',
    })
  );
}

