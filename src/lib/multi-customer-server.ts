import { adminDb } from '@/services/firebase-server';
import type { MultiCustomerInfo } from './accounts-enquiry-helper';

export interface VerifiedMultiCustomerInfo extends MultiCustomerInfo {
  childCount?: number;
}

/**
 * Returns true if the Firestore document represents an active Signed Customer
 * (not Lost, Lost Customer, Unqualified, or Cancelled).
 */
export function isSignedCustomerDoc(
  collection: 'companies' | 'leads',
  data: Record<string, any> | undefined | null
): boolean {
  if (!data) return false;

  const status = String(data.status || '').trim().toLowerCase();
  const custStatus = String(data.customerStatus || '').trim().toLowerCase();

  if (
    status === 'lost' ||
    status === 'lost customer' ||
    status === 'cancelled' ||
    status === 'unqualified' ||
    custStatus === 'lost' ||
    custStatus === 'lost customer' ||
    custStatus === 'cancelled' ||
    custStatus === 'unqualified' ||
    data.isLost === true ||
    data.isDeleted === true
  ) {
    return false;
  }

  if (collection === 'companies') {
    return true;
  }

  return (
    custStatus === 'signed customer' ||
    custStatus === 'signed' ||
    custStatus === 'won' ||
    status === 'signed customer' ||
    status === 'signed' ||
    status === 'won'
  );
}

function getParentId(data: Record<string, any> | undefined | null): string {
  if (!data) return '';
  return String(
    data.parentCompanyId ||
      data.parentLeadId ||
      data.createdParentLeadId ||
      data.parentProspectPlusId ||
      ''
  ).trim();
}

async function fetchDocsByIds(
  ids: string[]
): Promise<Map<string, { id: string; collection: 'companies' | 'leads'; data: Record<string, any> }>> {
  const result = new Map<
    string,
    { id: string; collection: 'companies' | 'leads'; data: Record<string, any> }
  >();
  const uniqueIds = Array.from(new Set(ids.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return result;

  const unresolved: string[] = [];
  const chunkSize = 100;

  for (let i = 0; i < uniqueIds.length; i += chunkSize) {
    const chunk = uniqueIds.slice(i, i + chunkSize);
    const refs = chunk.map((id) => adminDb.collection('companies').doc(id));
    const snaps = await adminDb.getAll(...refs).catch(() => []);
    snaps.forEach((snap, idx) => {
      const id = chunk[idx];
      if (snap && snap.exists) {
        result.set(id, { id, collection: 'companies', data: snap.data() || {} });
      } else {
        unresolved.push(id);
      }
    });
  }

  for (let i = 0; i < unresolved.length; i += chunkSize) {
    const chunk = unresolved.slice(i, i + chunkSize);
    const refs = chunk.map((id) => adminDb.collection('leads').doc(id));
    const snaps = await adminDb.getAll(...refs).catch(() => []);
    snaps.forEach((snap, idx) => {
      const id = chunk[idx];
      if (snap && snap.exists) {
        result.set(id, { id, collection: 'leads', data: snap.data() || {} });
      }
    });
  }

  return result;
}

async function fetchChildrenByParentIds(
  parentIds: string[]
): Promise<Map<string, Array<{ id: string; collection: 'companies' | 'leads'; data: Record<string, any> }>>> {
  const byParent = new Map<
    string,
    Array<{ id: string; collection: 'companies' | 'leads'; data: Record<string, any> }>
  >();
  const uniqueParents = Array.from(new Set(parentIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueParents.length === 0) return byParent;

  const seenPerParent = new Map<string, Set<string>>();
  const addMatch = (
    parentId: string,
    docId: string,
    col: 'companies' | 'leads',
    data: Record<string, any>
  ) => {
    if (!parentId || docId === parentId) return;
    let seen = seenPerParent.get(parentId);
    if (!seen) {
      seen = new Set();
      seenPerParent.set(parentId, seen);
    }
    const key = `${col}:${docId}`;
    if (seen.has(key)) return;
    seen.add(key);

    const list = byParent.get(parentId) || [];
    list.push({ id: docId, collection: col, data });
    byParent.set(parentId, list);
  };

  // Firestore `in` supports up to 30 values per query
  const chunkSize = 30;
  for (let i = 0; i < uniqueParents.length; i += chunkSize) {
    const chunk = uniqueParents.slice(i, i + chunkSize);
    const queries: Array<Promise<{ col: 'companies' | 'leads'; snap: FirebaseFirestore.QuerySnapshot | null }>> = [];

    for (const col of ['companies', 'leads'] as const) {
      for (const field of ['parentCompanyId', 'parentLeadId', 'createdParentLeadId'] as const) {
        queries.push(
          adminDb
            .collection(col)
            .where(field, 'in', chunk)
            .get()
            .then((snap) => ({ col, snap }))
            .catch(() => ({ col, snap: null }))
        );
      }
    }

    const snaps = await Promise.all(queries);
    for (const { col, snap } of snaps) {
      if (!snap || snap.empty) continue;
      for (const docSnap of snap.docs) {
        const d = docSnap.data() || {};
        for (const field of ['parentCompanyId', 'parentLeadId', 'createdParentLeadId'] as const) {
          const pId = String(d[field] || '').trim();
          if (pId && chunk.includes(pId)) {
            addMatch(pId, docSnap.id, col, d);
          }
        }
      }
    }
  }

  return byParent;
}

/**
 * Batch-resolves multi-customer status for a list of customer IDs.
 * A customer is flagged as Multi-Customer ONLY when:
 * 1) The customer itself is an active Signed Customer, AND
 * 2) There is at least one OTHER active Signed Customer in its multi-site family
 *    (a signed parent, signed sibling, or signed child site).
 */
export async function batchResolveVerifiedMultiCustomerInfo(
  customerIds: string[]
): Promise<Map<string, VerifiedMultiCustomerInfo>> {
  const results = new Map<string, VerifiedMultiCustomerInfo>();
  const uniqueIds = Array.from(new Set(customerIds.map((id) => String(id || '').trim()).filter(Boolean)));
  if (uniqueIds.length === 0) return results;

  const docsMap = await fetchDocsByIds(uniqueIds);

  const signedCustomerIds: string[] = [];
  const parentIdsToFetch: string[] = [];
  const familyParentKeysToQueryChildren: string[] = [];

  for (const id of uniqueIds) {
    const entry = docsMap.get(id);
    if (!entry || !isSignedCustomerDoc(entry.collection, entry.data)) {
      results.set(id, { isMultiCustomer: false, childCount: 0 });
      continue;
    }

    signedCustomerIds.push(id);
    const parentId = getParentId(entry.data);
    if (parentId && parentId !== id) {
      if (!docsMap.has(parentId)) {
        parentIdsToFetch.push(parentId);
      }
      familyParentKeysToQueryChildren.push(parentId);
    } else {
      familyParentKeysToQueryChildren.push(id);
    }
  }

  if (signedCustomerIds.length === 0) return results;

  const [extraParentDocs, childrenByParent] = await Promise.all([
    fetchDocsByIds(parentIdsToFetch),
    fetchChildrenByParentIds(familyParentKeysToQueryChildren),
  ]);

  extraParentDocs.forEach((v, k) => docsMap.set(k, v));

  for (const id of signedCustomerIds) {
    const entry = docsMap.get(id)!;
    const parentId = getParentId(entry.data);

    if (parentId && parentId !== id) {
      const parentEntry = docsMap.get(parentId);
      const parentIsSigned = parentEntry
        ? isSignedCustomerDoc(parentEntry.collection, parentEntry.data)
        : false;

      const siblings = childrenByParent.get(parentId) || [];
      const otherSignedSiblings = siblings.filter(
        (s) => s.id !== id && isSignedCustomerDoc(s.collection, s.data)
      );

      const otherSignedCount = (parentIsSigned ? 1 : 0) + otherSignedSiblings.length;
      if (otherSignedCount === 0) {
        results.set(id, { isMultiCustomer: false, childCount: 0 });
      } else {
        const parentName =
          String(
            entry.data.parentCompanyName ||
              parentEntry?.data?.companyName ||
              parentEntry?.data?.name ||
              ''
          ).trim() || undefined;
        results.set(id, {
          isMultiCustomer: true,
          role: 'child',
          parentCompanyId: parentId,
          parentCompanyName: parentName,
          childCount: otherSignedSiblings.length,
        });
      }
    } else {
      const children = childrenByParent.get(id) || [];
      const signedChildren = children.filter(
        (c) => c.id !== id && isSignedCustomerDoc(c.collection, c.data)
      );
      if (signedChildren.length === 0) {
        results.set(id, { isMultiCustomer: false, childCount: 0 });
      } else {
        results.set(id, {
          isMultiCustomer: true,
          role: 'parent',
          childCount: signedChildren.length,
        });
      }
    }
  }

  return results;
}

export async function resolveVerifiedMultiCustomerInfo(
  customerId: string
): Promise<VerifiedMultiCustomerInfo> {
  if (!customerId) return { isMultiCustomer: false, childCount: 0 };
  const map = await batchResolveVerifiedMultiCustomerInfo([customerId]);
  return map.get(customerId) || { isMultiCustomer: false, childCount: 0 };
}
