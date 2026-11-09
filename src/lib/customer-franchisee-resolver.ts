import { collection, doc, getDoc, getDocs, limit, query, where, Firestore } from 'firebase/firestore';

// In-memory caches to prevent redundant network fetches
const franchiseeDirectoryCache = new Map<string, string>();
let isDirectoryLoaded = false;
const customerFranchiseeCache = new Map<string, string>();

/**
 * Loads the 'franchisees' collection into an in-memory map of ID/internalId/name -> official Name.
 */
export async function ensureFranchiseeDirectory(firestore: Firestore): Promise<Map<string, string>> {
  if (isDirectoryLoaded && franchiseeDirectoryCache.size > 0) {
    return franchiseeDirectoryCache;
  }

  try {
    const snap = await getDocs(collection(firestore, 'franchisees'));
    snap.docs.forEach((docSnap) => {
      const data = docSnap.data();
      const officialName = (data.name || data.franchiseeName || '').toString().trim();
      if (!officialName) return;

      franchiseeDirectoryCache.set(docSnap.id, officialName);
      if (data.internalId) {
        franchiseeDirectoryCache.set(String(data.internalId).trim(), officialName);
      }
      if (data.internalid) {
        franchiseeDirectoryCache.set(String(data.internalid).trim(), officialName);
      }
      franchiseeDirectoryCache.set(officialName.toLowerCase(), officialName);
    });
    isDirectoryLoaded = true;
  } catch (err) {
    console.warn('[customer-franchisee-resolver] Error loading franchisees collection:', err);
  }

  return franchiseeDirectoryCache;
}

/**
 * Extracts the franchisee display name from a Company or Lead document data object.
 */
export function extractFranchiseeFromDocData(data: any, directory?: Map<string, string>): string | null {
  if (!data || typeof data !== 'object') return null;

  const dir = directory || franchiseeDirectoryCache;

  // 1. Direct string name fields
  const directName = data.franchisee || data.franchiseeName || data.franchise || data.assignedFranchisee;
  if (directName && typeof directName === 'string') {
    const trimmed = directName.trim();
    if (trimmed && trimmed.toLowerCase() !== 'unassigned') {
      if (dir.has(trimmed.toLowerCase())) {
        return dir.get(trimmed.toLowerCase())!;
      }
      return trimmed;
    }
  }

  // 2. linkedFranchisees array (commonly found on company profiles)
  if (Array.isArray(data.linkedFranchisees) && data.linkedFranchisees.length > 0) {
    for (const lf of data.linkedFranchisees) {
      if (!lf) continue;
      const lfName = (lf.name || lf.franchiseeName || '').toString().trim();
      if (lfName && lfName.toLowerCase() !== 'unassigned') {
        if (dir.has(lfName.toLowerCase())) {
          return dir.get(lfName.toLowerCase())!;
        }
        return lfName;
      }
      const lfId = (lf.franchiseeId || lf.internalId || lf.id || '').toString().trim();
      if (lfId && dir.has(lfId)) {
        return dir.get(lfId)!;
      }
    }
  }

  // 3. Franchisee ID fields (internalId or document ID mapped via franchisees collection)
  const idCandidates = [
    data.franchisee_id,
    data.franchiseeId,
    data.franchiseeInternalId,
    data.franchiseId
  ];
  for (const rawId of idCandidates) {
    if (rawId !== undefined && rawId !== null) {
      const cleanId = String(rawId).trim();
      if (cleanId && dir.has(cleanId)) {
        return dir.get(cleanId)!;
      }
    }
  }

  return null;
}

export interface CustomerLookupItem {
  id?: string;
  leadId?: string;
  prospectPlusId?: string;
  netsuiteId?: string;
  companyName?: string;
  franchisee?: string;
  franchiseeName?: string;
  [key: string]: any;
}

/**
 * Resolves the linked franchisee name for a single customer / request item.
 */
export async function resolveCustomerFranchisee(
  firestore: Firestore,
  item: CustomerLookupItem
): Promise<string> {
  const dir = await ensureFranchiseeDirectory(firestore);

  // If already assigned a valid franchisee (and not 'Unassigned')
  const currentFran = (item.franchisee || item.franchiseeName || '').toString().trim();
  if (currentFran && currentFran.toLowerCase() !== 'unassigned') {
    if (dir.has(currentFran.toLowerCase())) {
      return dir.get(currentFran.toLowerCase())!;
    }
    return currentFran;
  }

  // Check cache by identifiers
  const cacheKeys: string[] = [];
  if (item.leadId) cacheKeys.push(`id:${item.leadId}`);
  if (item.prospectPlusId) cacheKeys.push(`p:${item.prospectPlusId}`);
  if (item.netsuiteId) cacheKeys.push(`ns:${item.netsuiteId}`);
  if (item.companyName && item.companyName !== 'Unknown Company') {
    cacheKeys.push(`name:${item.companyName.trim().toLowerCase()}`);
  }

  for (const k of cacheKeys) {
    if (customerFranchiseeCache.has(k)) {
      return customerFranchiseeCache.get(k)!;
    }
  }

  let resolvedFranchisee: string | null = null;

  // 1. Direct document lookup by leadId in 'companies', then 'leads'
  if (item.leadId) {
    try {
      const compSnap = await getDoc(doc(firestore, 'companies', item.leadId));
      if (compSnap.exists()) {
        resolvedFranchisee = extractFranchiseeFromDocData(compSnap.data(), dir);
      }
    } catch {
      // Ignore not found or permission error
    }

    if (!resolvedFranchisee) {
      try {
        const leadSnap = await getDoc(doc(firestore, 'leads', item.leadId));
        if (leadSnap.exists()) {
          resolvedFranchisee = extractFranchiseeFromDocData(leadSnap.data(), dir);
        }
      } catch {
        // Ignore
      }
    }
  }

  // 2. Query by prospectPlusId in 'companies', then 'leads'
  if (!resolvedFranchisee && item.prospectPlusId) {
    try {
      const q = query(collection(firestore, 'companies'), where('prospectPlusId', '==', item.prospectPlusId), limit(1));
      const qSnap = await getDocs(q);
      if (!qSnap.empty) {
        resolvedFranchisee = extractFranchiseeFromDocData(qSnap.docs[0].data(), dir);
      }
    } catch {}

    if (!resolvedFranchisee) {
      try {
        const q = query(collection(firestore, 'leads'), where('prospectPlusId', '==', item.prospectPlusId), limit(1));
        const qSnap = await getDocs(q);
        if (!qSnap.empty) {
          resolvedFranchisee = extractFranchiseeFromDocData(qSnap.docs[0].data(), dir);
        }
      } catch {}
    }
  }

  // 3. Query by netsuiteId / internalid in 'companies', then 'leads'
  if (!resolvedFranchisee && item.netsuiteId) {
    const nsCandidates: (string | number)[] = [item.netsuiteId];
    if (!isNaN(Number(item.netsuiteId))) {
      nsCandidates.push(Number(item.netsuiteId));
    }

    for (const nsVal of nsCandidates) {
      if (resolvedFranchisee) break;
      for (const field of ['netsuiteId', 'internalid', 'internalId']) {
        if (resolvedFranchisee) break;
        try {
          const q = query(collection(firestore, 'companies'), where(field, '==', nsVal), limit(1));
          const qSnap = await getDocs(q);
          if (!qSnap.empty) {
            resolvedFranchisee = extractFranchiseeFromDocData(qSnap.docs[0].data(), dir);
          }
        } catch {}

        if (!resolvedFranchisee) {
          try {
            const q = query(collection(firestore, 'leads'), where(field, '==', nsVal), limit(1));
            const qSnap = await getDocs(q);
            if (!qSnap.empty) {
              resolvedFranchisee = extractFranchiseeFromDocData(qSnap.docs[0].data(), dir);
            }
          } catch {}
        }
      }
    }
  }

  // 4. Query by companyName if still not resolved
  if (!resolvedFranchisee && item.companyName && item.companyName.trim() && item.companyName !== 'Unknown Company') {
    try {
      const q = query(collection(firestore, 'companies'), where('companyName', '==', item.companyName.trim()), limit(1));
      const qSnap = await getDocs(q);
      if (!qSnap.empty) {
        resolvedFranchisee = extractFranchiseeFromDocData(qSnap.docs[0].data(), dir);
      }
    } catch {}

    if (!resolvedFranchisee) {
      try {
        const q = query(collection(firestore, 'leads'), where('companyName', '==', item.companyName.trim()), limit(1));
        const qSnap = await getDocs(q);
        if (!qSnap.empty) {
          resolvedFranchisee = extractFranchiseeFromDocData(qSnap.docs[0].data(), dir);
        }
      } catch {}
    }
  }

  const finalName = resolvedFranchisee || 'Unassigned';

  // Cache for future lookups
  for (const k of cacheKeys) {
    customerFranchiseeCache.set(k, finalName);
  }

  return finalName;
}

/**
 * Enriches a list of items with the linked franchisee name in parallel batches.
 */
export async function batchResolveFranchisees<T extends CustomerLookupItem>(
  firestore: Firestore,
  items: T[],
  concurrency = 15
): Promise<T[]> {
  await ensureFranchiseeDirectory(firestore);

  // Filter items that need resolution
  const needsResolution = items.filter(
    (item) => !item.franchisee || item.franchisee === 'Unassigned'
  );

  if (needsResolution.length === 0) {
    return items;
  }

  // Process in chunks to maintain low latency and avoid throttling
  for (let i = 0; i < needsResolution.length; i += concurrency) {
    const chunk = needsResolution.slice(i, i + concurrency);
    await Promise.all(
      chunk.map(async (item) => {
        try {
          const fran = await resolveCustomerFranchisee(firestore, item);
          if (fran && fran !== 'Unassigned') {
            item.franchisee = fran;
            if (item.franchiseeName !== undefined) {
              item.franchiseeName = fran;
            }
          }
        } catch (err) {
          console.warn('[customer-franchisee-resolver] Resolution failed for item:', item.id || item.companyName, err);
        }
      })
    );
  }

  return items;
}
