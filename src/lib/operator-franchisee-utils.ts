export interface FranchiseeRef {
  id?: string;
  internalId?: string | number;
  name?: string;
}

/**
 * Extracts individual franchisee IDs or names from a raw field that may be
 * a string, comma-separated string, array, or object.
 */
export function extractOperatorFranchiseeTokens(raw: unknown): string[] {
  if (!raw) return [];
  if (Array.isArray(raw)) {
    return raw.flatMap((item) => extractOperatorFranchiseeTokens(item));
  }
  if (typeof raw === 'object') {
    const obj = raw as Record<string, unknown>;
    return [
      ...extractOperatorFranchiseeTokens(obj.internalId),
      ...extractOperatorFranchiseeTokens(obj.franchiseeId),
      ...extractOperatorFranchiseeTokens(obj.id),
      ...extractOperatorFranchiseeTokens(obj.franchiseeName),
      ...extractOperatorFranchiseeTokens(obj.name),
    ];
  }
  const str = String(raw).trim();
  if (!str) return [];
  if (str.includes(',')) {
    return str
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [str];
}

/**
 * Extracts all franchisee tokens from an operator document, separating
 * main-territory tokens from additional linked-territory tokens.
 */
export function getOperatorFranchiseeTokens(op: Record<string, any>): {
  mainTokens: string[];
  linkedTokens: string[];
  allTokens: string[];
} {
  const mainTokens = [
    ...extractOperatorFranchiseeTokens(op.mainFranchiseeId),
    ...extractOperatorFranchiseeTokens(op.franchiseeId),
  ];
  const linkedTokens = [
    ...extractOperatorFranchiseeTokens(op.linkedFranchiseeIds),
    ...extractOperatorFranchiseeTokens(op.linkedFranchisees),
    ...extractOperatorFranchiseeTokens(op.multipleFranchiseeIds),
  ];
  const allTokens = Array.from(new Set([...mainTokens, ...linkedTokens]));
  return { mainTokens, linkedTokens, allTokens };
}

export interface ResolvedOperatorFranchisees {
  /** Resolved canonical franchisee IDs (from mainFranchiseeId / franchiseeId) */
  mainFranchiseeIds: string[];
  /** All resolved canonical franchisee IDs (main + linked) */
  allFranchiseeIds: string[];
  /** Human-readable display names for all linked franchisees */
  displayNames: string[];
  /** Any raw tokens that could not be matched to a known franchisee */
  unresolvedTokens: string[];
}

/**
 * Resolves an operator's franchisee references (IDs, names, or comma-separated strings)
 * against the known franchisees list.
 */
export function resolveOperatorFranchisees(
  op: Record<string, any>,
  franchisees: FranchiseeRef[]
): ResolvedOperatorFranchisees {
  const byId = new Map<string, { id: string; name: string }>();
  const byName = new Map<string, { id: string; name: string }>();

  for (const f of franchisees) {
    const canonicalId = String(f.internalId ?? f.id ?? '').trim();
    const displayName = String(f.name || canonicalId).trim();
    if (canonicalId) {
      const entry = { id: canonicalId, name: displayName };
      byId.set(canonicalId, entry);
      if (f.id && String(f.id).trim() !== canonicalId) {
        byId.set(String(f.id).trim(), entry);
      }
      if (f.name) {
        byName.set(f.name.trim().toLowerCase(), entry);
      }
    }
  }

  const resolveToken = (token: string): { id: string; name: string } | null => {
    const trimmed = token.trim();
    if (!trimmed) return null;
    return byId.get(trimmed) || byName.get(trimmed.toLowerCase()) || null;
  };

  const { mainTokens, allTokens } = getOperatorFranchiseeTokens(op);

  const mainFranchiseeIds: string[] = [];
  const mainSet = new Set<string>();
  for (const token of mainTokens) {
    const resolved = resolveToken(token);
    const id = resolved ? resolved.id : token;
    if (!mainSet.has(id)) {
      mainSet.add(id);
      mainFranchiseeIds.push(id);
    }
  }

  const allFranchiseeIds: string[] = [];
  const allIdSet = new Set<string>();
  const displayNames: string[] = [];
  const displayNameSet = new Set<string>();
  const unresolvedTokens: string[] = [];

  for (const token of allTokens) {
    const resolved = resolveToken(token);
    if (resolved) {
      if (!allIdSet.has(resolved.id)) {
        allIdSet.add(resolved.id);
        allFranchiseeIds.push(resolved.id);
      }
      if (resolved.name && !displayNameSet.has(resolved.name.toLowerCase())) {
        displayNameSet.add(resolved.name.toLowerCase());
        displayNames.push(resolved.name);
      }
    } else {
      if (!allIdSet.has(token)) {
        allIdSet.add(token);
        allFranchiseeIds.push(token);
      }
      if (!displayNameSet.has(token.toLowerCase())) {
        displayNameSet.add(token.toLowerCase());
        displayNames.push(token);
      }
      unresolvedTokens.push(token);
    }
  }

  return {
    mainFranchiseeIds,
    allFranchiseeIds,
    displayNames,
    unresolvedTokens,
  };
}

/**
 * Checks whether an operator document belongs to any of the target franchisee IDs or names.
 */
export function operatorMatchesFranchisee(
  op: Record<string, any>,
  targetIds: Set<string>,
  targetNamesLower?: Set<string>
): boolean {
  const { allTokens } = getOperatorFranchiseeTokens(op);
  return allTokens.some((token) => {
    if (targetIds.has(token)) return true;
    if (targetNamesLower && targetNamesLower.has(token.toLowerCase())) return true;
    return false;
  });
}
