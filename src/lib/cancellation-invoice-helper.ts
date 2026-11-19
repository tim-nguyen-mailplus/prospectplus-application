import { firestore } from '@/lib/firebase';
import { collection, getDocs, getDoc, doc, query, where, limit } from 'firebase/firestore';
import { Invoice } from '@/lib/types';
import {
  computeNetInvoiceMRR,
  InvoiceMrrSummary,
  MonthlyInvoiceBreakdown,
} from '@/lib/cancellation-invoice-calc';

export type { InvoiceMrrSummary, MonthlyInvoiceBreakdown };
export { computeNetInvoiceMRR };

export interface InvoiceAvgResult extends InvoiceMrrSummary {
  recentInvoices: Invoice[];
}

/**
 * Resolves all candidate Firestore company/lead document IDs given an array of candidate IDs
 * (e.g. leadId, companyId, netsuiteId, prospectPlusId).
 */
async function resolveFirestoreDocIds(candidateIds: string[]): Promise<string[]> {
  const resolved = new Set<string>();

  for (const rawId of candidateIds) {
    if (!rawId || typeof rawId !== 'string') continue;
    const cleanId = rawId.trim();
    if (!cleanId) continue;

    // 1. Direct document check in companies & leads
    try {
      const compSnap = await getDoc(doc(firestore, 'companies', cleanId));
      if (compSnap.exists()) {
        resolved.add(compSnap.id);
      }
    } catch { }

    try {
      const leadSnap = await getDoc(doc(firestore, 'leads', cleanId));
      if (leadSnap.exists()) {
        resolved.add(leadSnap.id);
      }
    } catch { }

    // 2. Query companies collection by netsuiteId, internalid (string or number), prospectPlusId
    const searchKeys = ['netsuiteId', 'internalid', 'internalId', 'prospectPlusId', 'customerEntityId'];

    for (const key of searchKeys) {
      try {
        const qComp = query(collection(firestore, 'companies'), where(key, '==', cleanId), limit(1));
        const qSnap = await getDocs(qComp);
        if (!qSnap.empty) {
          resolved.add(qSnap.docs[0].id);
        }
      } catch { }

      if (!isNaN(Number(cleanId))) {
        try {
          const qCompNum = query(collection(firestore, 'companies'), where(key, '==', Number(cleanId)), limit(1));
          const qSnapNum = await getDocs(qCompNum);
          if (!qSnapNum.empty) {
            resolved.add(qSnapNum.docs[0].id);
          }
        } catch { }
      }
    }

    // 3. Query leads collection by netsuiteId, internalid
    for (const key of ['netsuiteId', 'internalid', 'internalId']) {
      try {
        const qLead = query(collection(firestore, 'leads'), where(key, '==', cleanId), limit(1));
        const qSnap = await getDocs(qLead);
        if (!qSnap.empty) {
          resolved.add(qSnap.docs[0].id);
        }
      } catch { }

      if (!isNaN(Number(cleanId))) {
        try {
          const qLeadNum = query(collection(firestore, 'leads'), where(key, '==', Number(cleanId)), limit(1));
          const qSnapNum = await getDocs(qLeadNum);
          if (!qSnapNum.empty) {
            resolved.add(qSnapNum.docs[0].id);
          }
        } catch { }
      }
    }
  }

  return Array.from(resolved);
}

/**
 * Fetches invoices for a given customer from Firestore across all resolved company/lead document IDs,
 * and calculates the net average monthly invoice value (after deducting credit memos) over up to 3
 * available billing months PRIOR to the cancellation/most-recent month.
 */
export async function fetch3MonthAvgInvoiceMRR(
  companyId?: string,
  leadId?: string,
  netsuiteId?: string,
  prospectPlusId?: string,
  referenceDate?: string
): Promise<InvoiceAvgResult> {
  const candidateIds = Array.from(new Set([companyId, leadId, netsuiteId, prospectPlusId].filter(Boolean) as string[]));

  if (candidateIds.length === 0) {
    return {
      ...computeNetInvoiceMRR([], { isSignedCustomer: false }),
      recentInvoices: [],
    };
  }

  const docIdsToQuery = await resolveFirestoreDocIds(candidateIds);
  const targetIds = docIdsToQuery.length > 0 ? docIdsToQuery : candidateIds;

  const rawInvoices: Invoice[] = [];
  const isSignedCustomer = docIdsToQuery.length > 0;

  for (const id of targetIds) {
    try {
      const compInvoicesRef = collection(firestore, 'companies', id, 'invoices');
      const compSnap = await getDocs(compInvoicesRef);
      if (!compSnap.empty) {
        compSnap.forEach((d) => {
          rawInvoices.push({ id: d.id, ...d.data() } as Invoice);
        });
      }

      const leadInvoicesRef = collection(firestore, 'leads', id, 'invoices');
      const leadSnap = await getDocs(leadInvoicesRef);
      if (!leadSnap.empty) {
        leadSnap.forEach((d) => {
          rawInvoices.push({ id: d.id, ...d.data() } as Invoice);
        });
      }
    } catch (e) {
      console.error(`Error fetching invoices for ID ${id}:`, e);
    }
  }

  const summary = computeNetInvoiceMRR(rawInvoices, {
    referenceDate,
    isSignedCustomer,
  });

  return {
    ...summary,
    recentInvoices: rawInvoices,
  };
}
