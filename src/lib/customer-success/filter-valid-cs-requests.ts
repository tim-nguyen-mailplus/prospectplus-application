import {
  collection,
  documentId,
  Firestore,
  getDocs,
  limit,
  query,
  where,
} from 'firebase/firestore';

export interface CSRequestEntityRef {
  leadId?: string | null;
  prospectPlusId?: string | null;
  netsuiteId?: string | null;
  companyName?: string | null;
}

export interface EntityExistenceChecker {
  findExistingIds: (ids: string[]) => Promise<Set<string>>;
  hasFallbackMatch: (item: CSRequestEntityRef) => Promise<boolean>;
}

const FIRESTORE_IN_CHUNK_SIZE = 30;

function normalizeNonEmpty(value?: string | null): string {
  return typeof value === 'string' ? value.trim() : String(value ?? '').trim();
}

function isValidDocId(id: string): boolean {
  return id.length > 0 && !id.includes('/');
}

async function queryExistsByField(
  firestore: Firestore,
  collectionName: 'companies' | 'leads',
  field: string,
  value: string | number
): Promise<boolean> {
  try {
    const q = query(
      collection(firestore, collectionName),
      where(field, '==', value),
      limit(1)
    );
    const snap = await getDocs(q);
    return !snap.empty;
  } catch {
    return false;
  }
}

export function createFirestoreEntityChecker(
  firestore: Firestore
): EntityExistenceChecker {
  return {
    async findExistingIds(ids: string[]): Promise<Set<string>> {
      const existing = new Set<string>();
      const validIds = ids.filter(isValidDocId);
      if (validIds.length === 0) return existing;

      const chunks: string[][] = [];
      for (let i = 0; i < validIds.length; i += FIRESTORE_IN_CHUNK_SIZE) {
        chunks.push(validIds.slice(i, i + FIRESTORE_IN_CHUNK_SIZE));
      }

      const snaps = await Promise.all(
        chunks.flatMap((chunk) => [
          getDocs(
            query(
              collection(firestore, 'companies'),
              where(documentId(), 'in', chunk)
            )
          ),
          getDocs(
            query(
              collection(firestore, 'leads'),
              where(documentId(), 'in', chunk)
            )
          ),
        ])
      );

      for (const snap of snaps) {
        for (const docSnap of snap.docs) {
          existing.add(docSnap.id);
        }
      }

      return existing;
    },

    async hasFallbackMatch(item: CSRequestEntityRef): Promise<boolean> {
      const prospectPlusId = normalizeNonEmpty(item.prospectPlusId);
      if (prospectPlusId) {
        if (await queryExistsByField(firestore, 'companies', 'prospectPlusId', prospectPlusId)) {
          return true;
        }
        if (await queryExistsByField(firestore, 'leads', 'prospectPlusId', prospectPlusId)) {
          return true;
        }
      }

      const netsuiteId = normalizeNonEmpty(item.netsuiteId);
      if (netsuiteId) {
        const candidates: (string | number)[] = [netsuiteId];
        if (!isNaN(Number(netsuiteId))) {
          candidates.push(Number(netsuiteId));
        }

        for (const candidate of candidates) {
          for (const field of ['netsuiteId', 'internalid', 'internalId']) {
            if (await queryExistsByField(firestore, 'companies', field, candidate)) {
              return true;
            }
            if (await queryExistsByField(firestore, 'leads', field, candidate)) {
              return true;
            }
          }
        }
      }

      const companyName = normalizeNonEmpty(item.companyName);
      if (companyName && companyName !== 'Unknown Company') {
        if (await queryExistsByField(firestore, 'companies', 'companyName', companyName)) {
          return true;
        }
        if (await queryExistsByField(firestore, 'leads', 'companyName', companyName)) {
          return true;
        }
      }

      return false;
    },
  };
}

/**
 * Filters CS requests so only those linked to an existing document in `companies` or `leads` remain.
 * When `leadId` is present, existence is checked strictly by document ID so deleted leads
 * are never accidentally matched to a different company with the same name.
 */
export async function filterRequestsWithExistingEntities<
  T extends CSRequestEntityRef,
>(items: T[], checker: EntityExistenceChecker): Promise<T[]> {
  if (items.length === 0) return [];

  const uniqueLeadIds = Array.from(
    new Set(
      items
        .map((item) => normalizeNonEmpty(item.leadId))
        .filter((id) => isValidDocId(id))
    )
  );

  const existingIds =
    uniqueLeadIds.length > 0
      ? await checker.findExistingIds(uniqueLeadIds)
      : new Set<string>();

  const fallbackResults = new Map<T, boolean>();
  const itemsNeedingFallback = items.filter(
    (item) => normalizeNonEmpty(item.leadId) === ''
  );

  if (itemsNeedingFallback.length > 0) {
    const concurrency = 10;
    for (let i = 0; i < itemsNeedingFallback.length; i += concurrency) {
      const chunk = itemsNeedingFallback.slice(i, i + concurrency);
      await Promise.all(
        chunk.map(async (item) => {
          const matched = await checker.hasFallbackMatch(item);
          fallbackResults.set(item, matched);
        })
      );
    }
  }

  return items.filter((item) => {
    const leadId = normalizeNonEmpty(item.leadId);
    if (leadId) {
      return isValidDocId(leadId) && existingIds.has(leadId);
    }
    return fallbackResults.get(item) === true;
  });
}

export async function filterValidCSRequests<T extends CSRequestEntityRef>(
  firestore: Firestore,
  items: T[]
): Promise<T[]> {
  return filterRequestsWithExistingEntities(
    items,
    createFirestoreEntityChecker(firestore)
  );
}
