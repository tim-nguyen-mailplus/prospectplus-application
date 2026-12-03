export interface AusPostSuburbMappingEntry {
  suburbs?: string;
  state?: string;
  post_code?: string;
  parent_lpo_id?: string;
}

export interface FranchiseeTerritoryRecord {
  id: string;
  internalId?: string;
  ausPostSuburbsJson?: AusPostSuburbMappingEntry[] | string;
}

const STATE_ALIASES: Record<string, string> = {
  'new south wales': 'nsw',
  'victoria': 'vic',
  'queensland': 'qld',
  'western australia': 'wa',
  'south australia': 'sa',
  'tasmania': 'tas',
  'australian capital territory': 'act',
  'northern territory': 'nt',
};

export function isValidParentLpoId(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  const lower = trimmed.toLowerCase();
  return trimmed !== '- None -' && lower !== 'none' && lower !== 'null' && lower !== 'undefined';
}

export function parseAusPostSuburbs(raw: unknown): AusPostSuburbMappingEntry[] {
  if (Array.isArray(raw)) return raw;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeField(value: unknown): string {
  return String(value ?? '').toLowerCase().trim();
}

function normalizeState(value: unknown): string {
  const norm = normalizeField(value);
  return STATE_ALIASES[norm] || norm;
}

function findMatchingSuburbLpoId(
  entries: AusPostSuburbMappingEntry[],
  city: string,
  state: string,
  zip: string
): string | null {
  if (!city || !state || !zip) return null;
  const match = entries.find(
    (t) =>
      normalizeField(t.suburbs) === city &&
      normalizeState(t.state) === state &&
      normalizeField(t.post_code) === zip &&
      isValidParentLpoId(t.parent_lpo_id)
  );
  return match?.parent_lpo_id?.trim() || null;
}

/**
 * Resolves a parent LPO ID for an opportunity/lead using franchisee `ausPostSuburbsJson` mappings.
 * Priority:
 * 1. Assigned franchisee (`franchisee_id` matching doc ID or `internalId`) — exact suburb/state/postcode match,
 *    then fallback to that franchisee's first mapped `parent_lpo_id`.
 * 2. All franchisees — exact 3-way suburb/state/postcode match.
 */
export function resolveMappedLpoIdFromFranchisees(
  op: any,
  franchisees: FranchiseeTerritoryRecord[]
): string | null {
  const city = normalizeField(op?.city || op?.suburb || op?.address?.city);
  const state = normalizeState(op?.state || op?.address?.state);
  const zip = normalizeField(op?.zip || op?.postcode || op?.address?.zip);
  const franchiseeId = op?.franchisee_id ? String(op.franchisee_id).trim() : '';

  if (franchiseeId) {
    const assigned = franchisees.find(
      (f) => f.id === franchiseeId || (f.internalId && String(f.internalId).trim() === franchiseeId)
    );
    if (assigned) {
      const entries = parseAusPostSuburbs(assigned.ausPostSuburbsJson);
      if (entries.length > 0) {
        const exactMatch = findMatchingSuburbLpoId(entries, city, state, zip);
        if (exactMatch) return exactMatch;

        const firstMapped = entries.find((t) => isValidParentLpoId(t.parent_lpo_id));
        if (firstMapped?.parent_lpo_id) return firstMapped.parent_lpo_id.trim();
      }
    }
  }

  if (!city || !state || !zip) return null;

  for (const f of franchisees) {
    const entries = parseAusPostSuburbs(f.ausPostSuburbsJson);
    if (entries.length === 0) continue;
    const match = findMatchingSuburbLpoId(entries, city, state, zip);
    if (match) return match;
  }

  return null;
}
