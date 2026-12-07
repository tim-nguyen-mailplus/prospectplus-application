import type { Firestore } from 'firebase-admin/firestore';
import type { Operator } from '@/lib/types';
import {
  FranchiseeRef,
  operatorMatchesFranchisee,
  resolveOperatorFranchisees,
} from '@/lib/operator-franchisee-utils';

/**
 * Resolves all alias IDs (doc.id, internalId) and lowercase names for the given
 * franchisee IDs and/or name from Firestore `franchisees`.
 */
export async function resolveFranchiseeAliasesAdmin(
  db: Firestore,
  franchiseeIds: Iterable<string>,
  franchiseeName?: string
): Promise<{ targetIds: Set<string>; targetNamesLower: Set<string> }> {
  const targetIds = new Set<string>();
  const targetNamesLower = new Set<string>();

  for (const id of franchiseeIds) {
    const trimmed = String(id || '').trim();
    if (trimmed && trimmed !== 'ALL') {
      targetIds.add(trimmed);
    }
  }
  if (franchiseeName && franchiseeName !== 'ALL') {
    const trimmedName = franchiseeName.trim().toLowerCase();
    if (trimmedName) targetNamesLower.add(trimmedName);
  }

  if (targetIds.size === 0 && targetNamesLower.size === 0) {
    return { targetIds, targetNamesLower };
  }

  const franSnap = await db.collection('franchisees').get();
  franSnap.docs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const docId = docSnap.id;
    const internalId = data.internalId !== undefined && data.internalId !== null ? String(data.internalId).trim() : '';
    const name = String(data.name || '').trim();
    const nameLower = name.toLowerCase();

    const matches =
      targetIds.has(docId) ||
      (internalId && targetIds.has(internalId)) ||
      (nameLower && targetNamesLower.has(nameLower));

    if (matches) {
      targetIds.add(docId);
      if (internalId) targetIds.add(internalId);
      if (nameLower) targetNamesLower.add(nameLower);
    }
  });

  return { targetIds, targetNamesLower };
}

/**
 * Fetches all operators linked to any of the given franchisee IDs or name,
 * handling mainFranchiseeId, linkedFranchiseeIds, linkedFranchisees,
 * multipleFranchiseeIds, comma-separated values, and name-based references.
 */
export async function fetchOperatorsForFranchiseesAdmin(
  db: Firestore,
  franchiseeIds: Iterable<string>,
  franchiseeName?: string
): Promise<Operator[]> {
  const { targetIds, targetNamesLower } = await resolveFranchiseeAliasesAdmin(
    db,
    franchiseeIds,
    franchiseeName
  );

  if (targetIds.size === 0 && targetNamesLower.size === 0) {
    return [];
  }

  const opsSnap = await db.collection('operators').get();
  const operatorsMap = new Map<string, Operator>();

  opsSnap.docs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    if (operatorMatchesFranchisee(data, targetIds, targetNamesLower)) {
      operatorsMap.set(docSnap.id, {
        internalId: docSnap.id,
        ...(data as any),
      } as Operator);
    }
  });

  return Array.from(operatorsMap.values()).sort((a, b) => {
    const nameA = `${a.givenNames || ''} ${a.surname || ''}`.trim();
    const nameB = `${b.givenNames || ''} ${b.surname || ''}`.trim();
    return nameA.localeCompare(nameB);
  });
}

/**
 * Normalizes an operator payload's `mainFranchiseeId` and `linkedFranchiseeIds`
 * so comma-separated strings and franchisee names are resolved to canonical IDs.
 */
export function normalizeOperatorFranchiseePayload<
  T extends { mainFranchiseeId: string; linkedFranchiseeIds?: string[] }
>(op: T, franchisees: FranchiseeRef[]): T {
  const resolved = resolveOperatorFranchisees(op, franchisees);
  const canonicalMain = resolved.mainFranchiseeIds[0] || op.mainFranchiseeId;
  const canonicalLinked = Array.from(
    new Set([...resolved.mainFranchiseeIds, ...resolved.allFranchiseeIds])
  ).filter(Boolean);

  return {
    ...op,
    mainFranchiseeId: canonicalMain,
    linkedFranchiseeIds: canonicalLinked,
  };
}
