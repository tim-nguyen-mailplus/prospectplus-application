import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { getAustralianPhoneVariations, phonesMatch } from '@/lib/phone-utils';

const db = getFirestore(adminApp);

const FIRESTORE_IN_LIMIT = 30;
const DEFAULT_LOOKUP_TIMEOUT_MS = 4000;

export type CallerMatchSource =
  | 'contacts_subcollection'
  | 'company_customer_phone'
  | 'company_accounts_phone'
  | 'lead_customer_phone'
  | 'cs_request'
  | 'franchisee'
  | 'operator';

export interface CallerMatchSummary {
  recordType: 'company' | 'lead' | 'cs_request' | 'franchisee' | 'operator';
  recordId: string;
  businessName: string | null;
  contactName: string | null;
  matchSource: CallerMatchSource;
}

export interface CallerLookupResult {
  found: boolean;
  contactName: string | null;
  businessName: string | null;
  customerName: string | null;
  recordType: 'company' | 'lead' | 'cs_request' | 'franchisee' | 'operator' | null;
  recordId: string | null;
  prospectPlusId: string | null;
  contactTitle: string | null;
  matchSource: CallerMatchSource | null;
  matchCount?: number;
  matches?: CallerMatchSummary[];
  latencyMs: number;
  timedOut?: boolean;
}

function chunkArray<T>(items: T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

function cleanString(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractContactName(contactData: Record<string, any> | undefined | null): string | null {
  if (!contactData) return null;
  const fullName = cleanString(contactData.name);
  if (fullName) return fullName;

  const combined = [cleanString(contactData.firstName), cleanString(contactData.lastName)]
    .filter(Boolean)
    .join(' ')
    .trim();
  return combined || null;
}

async function resolveContactForParent(
  collectionName: 'companies' | 'leads',
  docId: string,
  parentData: Record<string, any>,
  phoneNumber: string,
  preferAccountsPayable: boolean
): Promise<{ contactName: string | null; contactTitle: string | null }> {
  const contactsSnap = await db
    .collection(collectionName)
    .doc(docId)
    .collection('contacts')
    .limit(10)
    .get();

  if (!contactsSnap.empty) {
    const contacts = contactsSnap.docs.map((d) => d.data() || {});
    const phoneMatched = contacts.find((c) => phonesMatch(c.phone, phoneNumber));
    const accountsMatched = preferAccountsPayable
      ? contacts.find((c) => c.isAccountsPayable === true)
      : undefined;
    const primary = contacts.find((c) => c.isPrimary === true);
    const chosen = phoneMatched || accountsMatched || primary || contacts[0];

    const name = extractContactName(chosen);
    if (name) {
      return {
        contactName: name,
        contactTitle: cleanString(chosen?.title),
      };
    }
  }

  return {
    contactName:
      cleanString(parentData?.address?.attention) ||
      cleanString(parentData?.customerName) ||
      null,
    contactTitle: null,
  };
}

async function executeCallerLookup(
  phoneNumber: string,
  startedAt: number
): Promise<CallerLookupResult> {
  const variations = getAustralianPhoneVariations(phoneNumber);
  if (variations.length === 0) {
    return {
      found: false,
      contactName: null,
      businessName: null,
      customerName: null,
      recordType: null,
      recordId: null,
      prospectPlusId: null,
      contactTitle: null,
      matchSource: null,
      latencyMs: Date.now() - startedAt,
    };
  }

  const chunks = chunkArray(variations, FIRESTORE_IN_LIMIT);

  const [
    contactSnaps,
    companyCustomerSnaps,
    companyAccountsSnaps,
    leadCustomerSnaps,
    csRequestSnaps,
    franchiseeSnaps,
    operatorContactSnaps,
    operatorMobileSnaps,
  ] = await Promise.all([
    Promise.all(
      chunks.map((chunk) =>
        db.collectionGroup('contacts').where('phone', 'in', chunk).limit(5).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('companies').where('customerPhone', 'in', chunk).limit(5).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('companies').where('accountsPhone', 'in', chunk).limit(5).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('leads').where('customerPhone', 'in', chunk).limit(5).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('cs_requests').where('contactPhone', 'in', chunk).limit(3).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('franchisees').where('mobile', 'in', chunk).limit(3).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('operators').where('contactPhone', 'in', chunk).limit(3).get()
      )
    ),
    Promise.all(
      chunks.map((chunk) =>
        db.collection('operators').where('mobile', 'in', chunk).limit(3).get()
      )
    ),
  ]);

  const contactDocs = contactSnaps.flatMap((s) => s.docs);
  const companyCustomerDocs = companyCustomerSnaps.flatMap((s) => s.docs);
  const companyAccountsDocs = companyAccountsSnaps.flatMap((s) => s.docs);
  const leadCustomerDocs = leadCustomerSnaps.flatMap((s) => s.docs);
  const csRequestDocs = csRequestSnaps.flatMap((s) => s.docs);
  const franchiseeDocs = franchiseeSnaps.flatMap((s) => s.docs);
  const operatorDocs = [
    ...operatorContactSnaps.flatMap((s) => s.docs),
    ...operatorMobileSnaps.flatMap((s) => s.docs),
  ];

  const companyContactMatch = contactDocs.find(
    (d) => d.ref.parent.parent?.parent?.id === 'companies'
  );
  const leadContactMatch = contactDocs.find(
    (d) => d.ref.parent.parent?.parent?.id === 'leads'
  );

  // Collect deduplicated match summaries across all collections for multi-match disambiguation
  const seenMatchKeys = new Set<string>();
  const allMatches: CallerMatchSummary[] = [];
  const addMatch = (m: CallerMatchSummary) => {
    const key = `${m.recordType}:${m.recordId}`;
    if (!seenMatchKeys.has(key)) {
      seenMatchKeys.add(key);
      allMatches.push(m);
    }
  };

  for (const d of contactDocs) {
    const parentCol = d.ref.parent.parent?.parent?.id;
    const parentId = d.ref.parent.parent?.id;
    if ((parentCol === 'companies' || parentCol === 'leads') && parentId) {
      addMatch({
        recordType: parentCol === 'companies' ? 'company' : 'lead',
        recordId: parentId,
        businessName: null,
        contactName: extractContactName(d.data() || {}),
        matchSource: 'contacts_subcollection',
      });
    }
  }
  for (const d of companyCustomerDocs) {
    const data = d.data() || {};
    addMatch({
      recordType: 'company',
      recordId: d.id,
      businessName: cleanString(data.companyName),
      contactName: null,
      matchSource: 'company_customer_phone',
    });
  }
  for (const d of companyAccountsDocs) {
    const data = d.data() || {};
    addMatch({
      recordType: 'company',
      recordId: d.id,
      businessName: cleanString(data.companyName),
      contactName: null,
      matchSource: 'company_accounts_phone',
    });
  }
  for (const d of leadCustomerDocs) {
    const data = d.data() || {};
    addMatch({
      recordType: 'lead',
      recordId: d.id,
      businessName: cleanString(data.companyName),
      contactName: null,
      matchSource: 'lead_customer_phone',
    });
  }
  for (const d of csRequestDocs) {
    const data = d.data() || {};
    addMatch({
      recordType: data.leadId ? 'company' : 'cs_request',
      recordId: cleanString(data.leadId) || d.id,
      businessName: cleanString(data.companyName),
      contactName: cleanString(data.contactName),
      matchSource: 'cs_request',
    });
  }
  for (const d of franchiseeDocs) {
    const data = d.data() || {};
    const franName = cleanString(data.name) || cleanString(data.territoryName);
    addMatch({
      recordType: 'franchisee',
      recordId: d.id,
      businessName: franName,
      contactName: cleanString(data.mainContact) || franName,
      matchSource: 'franchisee',
    });
  }
  for (const d of operatorDocs) {
    const data = d.data() || {};
    const opName =
      cleanString(data.operatorName) ||
      [cleanString(data.givenNames), cleanString(data.surname)].filter(Boolean).join(' ').trim() ||
      [cleanString(data.firstName), cleanString(data.lastName)].filter(Boolean).join(' ').trim() ||
      'Operator';
    addMatch({
      recordType: 'operator',
      recordId: d.id,
      businessName: cleanString(data.franchiseeName) || opName,
      contactName: opName,
      matchSource: 'operator',
    });
  }

  const withMatches = (res: CallerLookupResult): CallerLookupResult => ({
    ...res,
    matchCount: allMatches.length || (res.found ? 1 : 0),
    matches: allMatches,
  });

  // Priority 1: Contact subcollection under an active company
  if (companyContactMatch) {
    const parentRef = companyContactMatch.ref.parent.parent!;
    const parentSnap = await parentRef.get();
    if (parentSnap.exists) {
      const parentData = parentSnap.data() || {};
      const contactData = companyContactMatch.data() || {};
      const businessName = cleanString(parentData.companyName);
      return withMatches({
        found: true,
        contactName: extractContactName(contactData),
        businessName,
        customerName: businessName,
        recordType: 'company',
        recordId: parentSnap.id,
        prospectPlusId: cleanString(parentData.prospectPlusId),
        contactTitle: cleanString(contactData.title),
        matchSource: 'contacts_subcollection',
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  // Priority 2: Company matched by customerPhone
  if (companyCustomerDocs.length > 0) {
    const companyDoc = companyCustomerDocs[0];
    const companyData = companyDoc.data() || {};
    const businessName = cleanString(companyData.companyName);
    const contact = await resolveContactForParent(
      'companies',
      companyDoc.id,
      companyData,
      phoneNumber,
      false
    );
    return withMatches({
      found: true,
      contactName: contact.contactName,
      businessName,
      customerName: businessName,
      recordType: 'company',
      recordId: companyDoc.id,
      prospectPlusId: cleanString(companyData.prospectPlusId),
      contactTitle: contact.contactTitle,
      matchSource: 'company_customer_phone',
      latencyMs: Date.now() - startedAt,
    });
  }

  // Priority 3: Company matched by accountsPhone
  if (companyAccountsDocs.length > 0) {
    const companyDoc = companyAccountsDocs[0];
    const companyData = companyDoc.data() || {};
    const businessName = cleanString(companyData.companyName);
    const contact = await resolveContactForParent(
      'companies',
      companyDoc.id,
      companyData,
      phoneNumber,
      true
    );
    return withMatches({
      found: true,
      contactName: contact.contactName,
      businessName,
      customerName: businessName,
      recordType: 'company',
      recordId: companyDoc.id,
      prospectPlusId: cleanString(companyData.prospectPlusId),
      contactTitle: contact.contactTitle,
      matchSource: 'company_accounts_phone',
      latencyMs: Date.now() - startedAt,
    });
  }

  // Priority 4: Contact subcollection under a lead
  if (leadContactMatch) {
    const parentRef = leadContactMatch.ref.parent.parent!;
    const parentSnap = await parentRef.get();
    if (parentSnap.exists) {
      const parentData = parentSnap.data() || {};
      const contactData = leadContactMatch.data() || {};
      const businessName = cleanString(parentData.companyName);
      return withMatches({
        found: true,
        contactName: extractContactName(contactData),
        businessName,
        customerName: businessName,
        recordType: 'lead',
        recordId: parentSnap.id,
        prospectPlusId: cleanString(parentData.prospectPlusId),
        contactTitle: cleanString(contactData.title),
        matchSource: 'contacts_subcollection',
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  // Priority 5: Lead matched by customerPhone
  if (leadCustomerDocs.length > 0) {
    const leadDoc = leadCustomerDocs[0];
    const leadData = leadDoc.data() || {};
    const businessName = cleanString(leadData.companyName);
    const contact = await resolveContactForParent(
      'leads',
      leadDoc.id,
      leadData,
      phoneNumber,
      false
    );
    return withMatches({
      found: true,
      contactName: contact.contactName,
      businessName,
      customerName: businessName,
      recordType: 'lead',
      recordId: leadDoc.id,
      prospectPlusId: cleanString(leadData.prospectPlusId),
      contactTitle: contact.contactTitle,
      matchSource: 'lead_customer_phone',
      latencyMs: Date.now() - startedAt,
    });
  }

  // Priority 6: Customer service request fallback
  if (csRequestDocs.length > 0) {
    const reqDoc = csRequestDocs[0];
    const reqData = reqDoc.data() || {};
    const businessName = cleanString(reqData.companyName);
    const contactName = cleanString(reqData.contactName);
    if (businessName || contactName) {
      return withMatches({
        found: true,
        contactName,
        businessName,
        customerName: businessName,
        recordType: reqData.leadId ? 'company' : 'cs_request',
        recordId: cleanString(reqData.leadId) || reqDoc.id,
        prospectPlusId: cleanString(reqData.prospectPlusId),
        contactTitle: null,
        matchSource: 'cs_request',
        latencyMs: Date.now() - startedAt,
      });
    }
  }

  // Priority 7: Franchisee matched by mobile
  if (franchiseeDocs.length > 0) {
    const franDoc = franchiseeDocs[0];
    const franData = franDoc.data() || {};
    const franchiseeName = cleanString(franData.name) || cleanString(franData.territoryName);
    const contactName = cleanString(franData.mainContact) || franchiseeName;
    return withMatches({
      found: true,
      contactName,
      businessName: franchiseeName,
      customerName: franchiseeName,
      recordType: 'franchisee',
      recordId: franDoc.id,
      prospectPlusId: null,
      contactTitle: 'Franchisee',
      matchSource: 'franchisee',
      latencyMs: Date.now() - startedAt,
    });
  }

  // Priority 8: Operator matched by contactPhone or mobile
  if (operatorDocs.length > 0) {
    const opDoc = operatorDocs[0];
    const opData = opDoc.data() || {};
    const opName =
      cleanString(opData.operatorName) ||
      [cleanString(opData.givenNames), cleanString(opData.surname)].filter(Boolean).join(' ').trim() ||
      [cleanString(opData.firstName), cleanString(opData.lastName)].filter(Boolean).join(' ').trim() ||
      'Operator';
    const franchiseeName = cleanString(opData.franchiseeName);
    return withMatches({
      found: true,
      contactName: opName,
      businessName: franchiseeName || opName,
      customerName: franchiseeName || opName,
      recordType: 'operator',
      recordId: opDoc.id,
      prospectPlusId: null,
      contactTitle: 'Operator',
      matchSource: 'operator',
      latencyMs: Date.now() - startedAt,
    });
  }

  return {
    found: false,
    contactName: null,
    businessName: null,
    customerName: null,
    recordType: null,
    recordId: null,
    prospectPlusId: null,
    contactTitle: null,
    matchSource: null,
    latencyMs: Date.now() - startedAt,
  };
}

/**
 * Looks up an incoming caller's contact name and business name by phone number.
 * Runs parallel Firestore `in` queries with a hard timeout guard (< 5s SLA).
 */
export async function lookupCallerByPhoneServer(
  phoneNumber: string,
  options?: { timeoutMs?: number }
): Promise<CallerLookupResult> {
  const startedAt = Date.now();
  const timeoutMs = options?.timeoutMs ?? DEFAULT_LOOKUP_TIMEOUT_MS;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeoutPromise = new Promise<CallerLookupResult>((resolve) => {
    timer = setTimeout(() => {
      resolve({
        found: false,
        contactName: null,
        businessName: null,
        customerName: null,
        recordType: null,
        recordId: null,
        prospectPlusId: null,
        contactTitle: null,
        matchSource: null,
        latencyMs: Date.now() - startedAt,
        timedOut: true,
      });
    }, timeoutMs);
  });

  try {
    return await Promise.race([
      executeCallerLookup(phoneNumber, startedAt),
      timeoutPromise,
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
