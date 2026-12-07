import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { Lead } from '@/lib/types';

const db = getFirestore(adminApp);

export interface LeadLookupMatch {
  lead: Lead;
  leadId: string;
  collectionName: 'companies' | 'leads';
}

/**
 * Robustly searches for all matching Lead or Company documents in Firestore by doc ID or NetSuite/ProspectPlus internal IDs.
 * Searches across the specified collections (defaulting to both 'companies' and 'leads'), handling String and Number data types, and deduplicates results.
 */
export async function findAllLeadsByIdOrInternalId(
  rawId: string,
  collections: readonly ('companies' | 'leads')[] = ['companies', 'leads']
): Promise<LeadLookupMatch[]> {
  if (!rawId || collections.length === 0) return [];
  const cleanId = String(rawId).trim();
  if (!cleanId) return [];

  const candidateQueries: Promise<LeadLookupMatch | null>[] = [];

  // 1. Direct Document ID match in companies and leads
  for (const colName of collections) {
    candidateQueries.push(
      db.collection(colName).doc(cleanId).get()
        .then(docSnap => docSnap.exists ? { lead: { id: docSnap.id, ...docSnap.data() } as Lead, leadId: docSnap.id, collectionName: colName } : null)
        .catch(() => null)
    );
  }

  // 2. Candidate fields in Firestore documents
  const searchFields = [
    'internalid',
    'internalId',
    'netsuiteId',
    'prospectPlusId',
    'prospectplusId',
    'prospect_plus_id',
    'salesRecordInternalId',
    'callId',
    'aircallId',
    'aircallCallId',
    'lastCallId',
    'id'
  ];

  const strippedCallId = cleanId.replace(/^(aircall|call)[\s\-_:]*/i, '');
  const isNumeric = !isNaN(Number(cleanId)) && cleanId.length > 0;
  const numVal = isNumeric ? Number(cleanId) : null;
  const isStrippedNumeric = !isNaN(Number(strippedCallId)) && strippedCallId.length > 0;
  const strippedNumVal = isStrippedNumeric ? Number(strippedCallId) : null;

  for (const colName of collections) {
    // Array fields: recentCallIds and searchKeywords
    for (const cId of [cleanId, strippedCallId].filter(Boolean)) {
      candidateQueries.push(
        db.collection(colName).where('recentCallIds', 'array-contains', cId).limit(1).get()
          .then(snap => snap.empty ? null : { lead: { id: snap.docs[0].id, ...snap.docs[0].data() } as Lead, leadId: snap.docs[0].id, collectionName: colName })
          .catch(() => null)
      );
      candidateQueries.push(
        db.collection(colName).where('searchKeywords', 'array-contains', cId).limit(1).get()
          .then(snap => snap.empty ? null : { lead: { id: snap.docs[0].id, ...snap.docs[0].data() } as Lead, leadId: snap.docs[0].id, collectionName: colName })
          .catch(() => null)
      );
    }

    // Direct scalar fields
    for (const field of searchFields) {
      candidateQueries.push(
        db.collection(colName).where(field, '==', cleanId).limit(1).get()
          .then(snap => snap.empty ? null : { lead: { id: snap.docs[0].id, ...snap.docs[0].data() } as Lead, leadId: snap.docs[0].id, collectionName: colName })
          .catch(() => null)
      );

      if (strippedCallId !== cleanId) {
        candidateQueries.push(
          db.collection(colName).where(field, '==', strippedCallId).limit(1).get()
            .then(snap => snap.empty ? null : { lead: { id: snap.docs[0].id, ...snap.docs[0].data() } as Lead, leadId: snap.docs[0].id, collectionName: colName })
            .catch(() => null)
        );
      }

      if (numVal !== null) {
        candidateQueries.push(
          db.collection(colName).where(field, '==', numVal).limit(1).get()
            .then(snap => snap.empty ? null : { lead: { id: snap.docs[0].id, ...snap.docs[0].data() } as Lead, leadId: snap.docs[0].id, collectionName: colName })
            .catch(() => null)
        );
      }

      if (strippedNumVal !== null && strippedNumVal !== numVal) {
        candidateQueries.push(
          db.collection(colName).where(field, '==', strippedNumVal).limit(1).get()
            .then(snap => snap.empty ? null : { lead: { id: snap.docs[0].id, ...snap.docs[0].data() } as Lead, leadId: snap.docs[0].id, collectionName: colName })
            .catch(() => null)
        );
      }
    }
  }

  // 3. Activity and Transcript collection groups
  const candidateCallIds = [cleanId, strippedCallId].filter(Boolean);
  for (const cId of candidateCallIds) {
    candidateQueries.push(
      db.collectionGroup('activity').where('callId', '==', cId).limit(1).get()
        .then(async snap => {
          if (snap.empty) return null;
          const parentRef = snap.docs[0].ref.parent.parent;
          if (!parentRef) return null;
          const pSnap = await parentRef.get();
          if (!pSnap.exists) return null;
          const colName = parentRef.parent?.id as 'companies' | 'leads';
          if (!collections.includes(colName)) return null;
          return { lead: { id: pSnap.id, ...pSnap.data() } as Lead, leadId: pSnap.id, collectionName: colName };
        })
        .catch(() => null)
    );
    candidateQueries.push(
      db.collectionGroup('transcripts').where('callId', '==', cId).limit(1).get()
        .then(async snap => {
          if (snap.empty) return null;
          const parentRef = snap.docs[0].ref.parent.parent;
          if (!parentRef) return null;
          const pSnap = await parentRef.get();
          if (!pSnap.exists) return null;
          const colName = parentRef.parent?.id as 'companies' | 'leads';
          if (!collections.includes(colName)) return null;
          return { lead: { id: pSnap.id, ...pSnap.data() } as Lead, leadId: pSnap.id, collectionName: colName };
        })
        .catch(() => null)
    );

    if (numVal !== null) {
      candidateQueries.push(
        db.collectionGroup('activity').where('callId', '==', numVal).limit(1).get()
          .then(async snap => {
            if (snap.empty) return null;
            const parentRef = snap.docs[0].ref.parent.parent;
            if (!parentRef) return null;
            const pSnap = await parentRef.get();
            if (!pSnap.exists) return null;
            const colName = parentRef.parent?.id as 'companies' | 'leads';
            if (!collections.includes(colName)) return null;
            return { lead: { id: pSnap.id, ...pSnap.data() } as Lead, leadId: pSnap.id, collectionName: colName };
          })
          .catch(() => null)
      );
      candidateQueries.push(
        db.collectionGroup('transcripts').where('callId', '==', numVal).limit(1).get()
          .then(async snap => {
            if (snap.empty) return null;
            const parentRef = snap.docs[0].ref.parent.parent;
            if (!parentRef) return null;
            const pSnap = await parentRef.get();
            if (!pSnap.exists) return null;
            const colName = parentRef.parent?.id as 'companies' | 'leads';
            if (!collections.includes(colName)) return null;
            return { lead: { id: pSnap.id, ...pSnap.data() } as Lead, leadId: pSnap.id, collectionName: colName };
          })
          .catch(() => null)
      );
    }
  }

  const results = await Promise.all(candidateQueries);
  const seen = new Set<string>();
  const matches: LeadLookupMatch[] = [];

  for (const res of results) {
    if (!res) continue;
    const key = `${res.collectionName}/${res.leadId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    matches.push(res);
  }

  // Ensure 'companies' matches appear before 'leads' matches
  matches.sort((a, b) => {
    if (a.collectionName === b.collectionName) return 0;
    return a.collectionName === 'companies' ? -1 : 1;
  });

  return matches;
}

/**
 * Robustly searches for a Lead or Company in Firestore by doc ID or NetSuite/ProspectPlus internal IDs.
 * Searches across the specified collections (defaulting to both 'companies' and 'leads'), handling String and Number data types.
 */
export async function findLeadByIdOrInternalId(
  rawId: string,
  collections: readonly ('companies' | 'leads')[] = ['companies', 'leads']
): Promise<LeadLookupMatch | null> {
  const matches = await findAllLeadsByIdOrInternalId(rawId, collections);
  return matches[0] ?? null;
}
