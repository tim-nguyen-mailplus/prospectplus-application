import { Firestore } from 'firebase-admin/firestore';
import {
  calculateFranchiseeBillFromInvoice,
  ChartOfAccountDoc,
  CustomerCreditMemoLine,
  DEFAULT_CHART_OF_ACCOUNTS,
  FranchiseeBill,
  FranchiseeBillSource,
  GLJournalEntry,
  GLJournalLine,
  hasValidLinkedFranchiseeBill,
  isCompanyOwnedFranchisee,
  isValidApplicationInvoiceForBill,
  resolveServiceAccountingCodes,
} from './accounting-types';
import { resolveBillOwnershipAttribution } from './invoice-visibility';
import { loadFranchiseeOwnershipRecords } from './invoice-visibility-server';

/**
 * Fetches the merged Chart of Accounts from Firestore 'chart_of_accounts' merged with DEFAULT_CHART_OF_ACCOUNTS.
 */
export async function getMergedChartOfAccounts(db: Firestore): Promise<ChartOfAccountDoc[]> {
  const byCode = new Map<string, ChartOfAccountDoc>();
  for (const def of DEFAULT_CHART_OF_ACCOUNTS) {
    byCode.set(def.code, { ...def });
  }

  try {
    const snap = await db.collection('chart_of_accounts').get();
    for (const docSnap of snap.docs) {
      const data = docSnap.data() || {};
      const code = String(data.code || docSnap.id).trim();
      if (!code) continue;
      const existing = byCode.get(code);
      byCode.set(code, {
        code,
        name: String(data.name || existing?.name || `Account ${code}`),
        type: (data.type || existing?.type || 'Revenue') as any,
        normalBalance: (data.normalBalance || existing?.normalBalance || 'Credit') as any,
        category: String(data.category || existing?.category || 'General'),
        description: String(data.description || existing?.description || ''),
        isSystemDefault: existing?.isSystemDefault ?? false,
        isActive: data.isActive !== false,
        updatedAt: data.updatedAt,
      });
    }
  } catch (err) {
    console.warn('[Accounting Server] Could not read chart_of_accounts collection:', err);
  }

  return Array.from(byCode.values()).sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * Resolves a franchisee record from Firestore by ID or name.
 */
export async function resolveFranchiseeData(
  db: Firestore,
  franchiseeId?: string | null,
  franchiseeName?: string | null,
  cachedFranchisees?: any[]
): Promise<Record<string, any> | null> {
  const targetId = String(franchiseeId || '').trim();
  const targetName = String(franchiseeName || '').trim().toLowerCase();

  let list = cachedFranchisees;
  if (!list) {
    try {
      // Try direct doc lookup first if targetId is present
      if (targetId) {
        const directSnap = await db.collection('franchisees').doc(targetId).get();
        if (directSnap.exists) {
          return { id: directSnap.id, ...directSnap.data() };
        }
      }
      const snap = await db.collection('franchisees').get();
      list = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch (err) {
      console.warn('[Accounting Server] Could not fetch franchisees collection:', err);
      return null;
    }
  }

  if (!list || list.length === 0) return null;

  if (targetId) {
    const byId = list.find(
      (f) => String(f.id) === targetId || String(f.internalId) === targetId
    );
    if (byId) return byId;
  }

  if (targetName) {
    const byName = list.find((f) => {
      const fName = String(f.name || '').trim().toLowerCase();
      return fName && (fName === targetName || fName.includes(targetName) || targetName.includes(fName));
    });
    if (byName) return byName;
  }

  return null;
}

/**
 * Synchronizes (creates or updates) the linked Franchisee Bill and General Ledger Journal Entries
 * whenever a Customer Invoice is created, updated, or its payment status changes.
 */
export async function syncFranchiseeBillAndLedgerForInvoice(
  db: Firestore,
  params: {
    invoiceId: string;
    invoiceData: Record<string, any>;
    companyDocRef?: FirebaseFirestore.DocumentReference | null;
    firestoreServices?: any[];
    cachedFranchisees?: any[];
    source?: FranchiseeBillSource;
  }
): Promise<{
  bill: FranchiseeBill;
  accrualJournalEntry: GLJournalEntry;
  paymentJournalEntry: GLJournalEntry | null;
}> {
  const {
    invoiceId,
    invoiceData,
    companyDocRef,
    firestoreServices,
    cachedFranchisees,
    source,
  } = params;

  const cleanInvoiceId = String(
    invoiceData.invoiceDocumentID ||
    invoiceData.documentId ||
    invoiceData.invoiceInternalID ||
    invoiceId
  )
    .trim()
    .replace(/^#/, '');

  // 1. Fetch services catalog if not provided
  let servicesCatalog = firestoreServices;
  if (!servicesCatalog) {
    try {
      const [sSnap, sfSnap] = await Promise.all([
        db.collection('services').get(),
        db.collection('surcharges_and_fees').get(),
      ]);
      servicesCatalog = [
        ...sSnap.docs.map((d) => ({ docId: d.id, ...d.data() })),
        ...sfSnap.docs.map((d) => ({ docId: d.id, ...d.data() })),
      ];
    } catch {
      servicesCatalog = [];
    }
  }

  // 1b. If customerName or franchisee is missing on invoiceData, read parent companyDocRef
  let enrichedInvoiceData: Record<string, any> = {
    ...invoiceData,
    source:
      source ||
      invoiceData.source ||
      (invoiceData.createdByUser || invoiceData.createdBy ? 'prospectplus_app' : undefined),
  };
  const hasValidCustomer =
    enrichedInvoiceData.companyName &&
    String(enrichedInvoiceData.companyName).trim().toLowerCase() !== 'customer';
  const hasValidFranchisee =
    (enrichedInvoiceData.franchiseeName &&
      !String(enrichedInvoiceData.franchiseeName).toLowerCase().includes('unassigned')) ||
    (enrichedInvoiceData.franchisee &&
      !String(enrichedInvoiceData.franchisee).toLowerCase().includes('unassigned')) ||
    (enrichedInvoiceData.franchiseeId &&
      String(enrichedInvoiceData.franchiseeId).toUpperCase() !== 'UNASSIGNED');

  if (!hasValidCustomer || !hasValidFranchisee) {
    try {
      let compSnap: FirebaseFirestore.DocumentSnapshot | null = null;
      if (companyDocRef) {
        compSnap = await companyDocRef.get();
      } else if (enrichedInvoiceData.companyId) {
        compSnap = await db.collection('companies').doc(String(enrichedInvoiceData.companyId)).get();
        if (!compSnap.exists) {
          compSnap = await db.collection('leads').doc(String(enrichedInvoiceData.companyId)).get();
        }
      }
      if (compSnap && compSnap.exists) {
        const cData = compSnap.data() || {};
        const resolvedCompName =
          cData.companyName || cData.company || cData.name || cData.customerName || '';
        const resolvedFranName =
          cData.franchisee || cData.franchiseeName || cData.assignedFranchisee || '';
        const resolvedFranId =
          cData.franchisee_id || cData.franchiseeInternalId || cData.franchiseeId || '';

        enrichedInvoiceData = {
          ...enrichedInvoiceData,
          companyId: enrichedInvoiceData.companyId || compSnap.id,
          companyName: hasValidCustomer
            ? enrichedInvoiceData.companyName
            : resolvedCompName || enrichedInvoiceData.companyName,
          customerName: hasValidCustomer
            ? enrichedInvoiceData.customerName || enrichedInvoiceData.companyName
            : resolvedCompName || enrichedInvoiceData.customerName,
          franchiseeName:
            enrichedInvoiceData.franchiseeName ||
            enrichedInvoiceData.franchisee ||
            resolvedFranName,
          franchisee:
            enrichedInvoiceData.franchisee ||
            enrichedInvoiceData.franchiseeName ||
            resolvedFranName,
          franchiseeId:
            enrichedInvoiceData.franchiseeId ||
            enrichedInvoiceData.franchisee_id ||
            resolvedFranId,
        };
      }
    } catch { }
  }

  // 2. Resolve franchisee record (for standard commissionRate, e.g. 70%)
  const franchiseeData = await resolveFranchiseeData(
    db,
    enrichedInvoiceData.franchiseeId || enrichedInvoiceData.franchisee_id,
    enrichedInvoiceData.franchiseeName || enrichedInvoiceData.franchisee,
    cachedFranchisees
  );

  // 3. Check if a bill already exists for this invoice
  const billDocId = `BILL-${cleanInvoiceId}`;
  const billRef = db.collection('franchisee_bills').doc(billDocId);
  let existingBill: Partial<FranchiseeBill> | null = null;
  try {
    const existingSnap = await billRef.get();
    if (existingSnap.exists) {
      existingBill = existingSnap.data() as Partial<FranchiseeBill>;
    }
  } catch { }

  // 3b. Strictly prevent automated-cascade bill creation for historical NetSuite invoices
  //     and for company-owned franchisees (e.g. Byron Bay)
  const isExistingCsvBill =
    existingBill?.source === 'csv_bulk_import' ||
    existingBill?.source === 'csv_import' ||
    (existingBill as any)?.importedFromCsv === true;

  const isCompanyOwned =
    enrichedInvoiceData.isCompanyOwned === true ||
    isCompanyOwnedFranchisee(
      franchiseeData,
      franchiseeData?.name ||
        franchiseeData?.franchiseeName ||
        enrichedInvoiceData.franchiseeName ||
        enrichedInvoiceData.franchisee
    );

  if (isCompanyOwned) {
    if (existingBill && !isExistingCsvBill) {
      await deleteLinkedBillAndLedgerForInvoice(db, cleanInvoiceId);
    }
    return {
      bill: null as any,
      accrualJournalEntry: null as any,
      paymentJournalEntry: null,
    };
  }

  const isAllowedAppInvoice = isValidApplicationInvoiceForBill(
    enrichedInvoiceData,
    franchiseeData?.franchiseeName || enrichedInvoiceData.franchiseeName,
    franchiseeData
  );

  if (!isExistingCsvBill && !isAllowedAppInvoice) {
    // This invoice is a historical NetSuite invoice without a genuine CSV-imported bill.
    // Do NOT generate a synthetic automated-cascade franchisee bill or GL entries!
    return {
      bill: null as any,
      accrualJournalEntry: null as any,
      paymentJournalEntry: null,
    };
  }

  // 4. Calculate the Franchisee Bill & GL Journal Entries
  const { bill, accrualJournalEntry, paymentJournalEntry } =
    calculateFranchiseeBillFromInvoice({
      invoiceId: cleanInvoiceId,
      invoiceData: enrichedInvoiceData,
      franchiseeData,
      servicesCatalog,
      existingBill,
    });

  // 4b. Attribute historical-period bills to the former owner (even if the company moved to a new owner)
  const franOwnershipList = await loadFranchiseeOwnershipRecords(db);
  const attribution = resolveBillOwnershipAttribution({
    franchisees: franOwnershipList,
    invoiceData: enrichedInvoiceData,
    invoiceOrBillDate: enrichedInvoiceData.invoiceDate || bill.billDate,
    existingBillFranchiseeId: existingBill?.franchiseeId,
  });
  if (attribution.ownerUserId) {
    (bill as any).ownerUserId = attribution.ownerUserId;
  }
  if (attribution.isHistoricalOwner && attribution.franchiseeId) {
    bill.franchiseeId = attribution.franchiseeId;
  }

  // 5. Persist Franchisee Bill in top-level `franchisee_bills` collection
  await billRef.set(bill, { merge: true });

  // 6. Persist Accrual Journal Entry (`JE-INV-{invoiceId}`)
  await db
    .collection('gl_journal_entries')
    .doc(accrualJournalEntry.id)
    .set(accrualJournalEntry, { merge: true });

  // 7. Persist or remove Payment Settlement Journal Entry (`JE-PAY-{invoiceId}`)
  const payJeRef = db.collection('gl_journal_entries').doc(`JE-PAY-${cleanInvoiceId}`);
  if (paymentJournalEntry) {
    await payJeRef.set(paymentJournalEntry, { merge: true });
  } else {
    // If invoice was reverted from Paid back to Open, remove any settlement journal entry
    try {
      const paySnap = await payJeRef.get();
      if (paySnap.exists) {
        await payJeRef.delete();
      }
    } catch { }
  }

  // 8. Enrich parent Customer Invoice document with lightweight foreign key pointer & accounting codes (Decoupled Storage Option 1)
  const invoiceAccountingPatch = {
    linkedBillId: bill.id,
    arAccountCode: '1200',
    apAccountCode: '2100',
  };

  try {
    if (companyDocRef) {
      await companyDocRef
        .collection('invoices')
        .doc(String(invoiceData.id || cleanInvoiceId))
        .set(invoiceAccountingPatch, { merge: true });
    } else if (invoiceData.companyId) {
      const compInvRef = db
        .collection('companies')
        .doc(String(invoiceData.companyId))
        .collection('invoices')
        .doc(String(invoiceData.id || cleanInvoiceId));
      const compInvSnap = await compInvRef.get();
      if (compInvSnap.exists) {
        await compInvRef.set(invoiceAccountingPatch, { merge: true });
      }
    }
  } catch (err) {
    console.warn('[Accounting Server] Warning updating invoice accounting summary:', err);
  }

  invalidateAccountingOverviewCache();
  return { bill, accrualJournalEntry, paymentJournalEntry };
}

/**
 * Deletes the linked Franchisee Bill and GL Journal Entries when a Customer Invoice is deleted.
 */
export async function deleteLinkedBillAndLedgerForInvoice(
  db: Firestore,
  invoiceId: string
): Promise<void> {
  const cleanId = String(invoiceId || '').trim().replace(/^#/, '');
  if (!cleanId) return;

  const billRef = db.collection('franchisee_bills').doc(`BILL-${cleanId}`);
  const invJeRef = db.collection('gl_journal_entries').doc(`JE-INV-${cleanId}`);
  const payJeRef = db.collection('gl_journal_entries').doc(`JE-PAY-${cleanId}`);

  await Promise.allSettled([
    billRef.delete(),
    invJeRef.delete(),
    payJeRef.delete(),
  ]);
  invalidateAccountingOverviewCache();
}

/**
 * Rebuilds/synchronizes all Franchisee Bills and GL Journal Entries from customer invoices,
 * batch-resolving parent `companies` (and `leads`) documents so Customer Name, Franchisee Name/ID,
 * and Invoice Payment Status are 100% accurate.
 */
export async function rebuildAllFranchiseeBillsFromInvoices(
  db: Firestore,
  options?: {
    franchisees?: Record<string, any>[];
    servicesCatalog?: Record<string, any>[];
    existingBillsMap?: Map<string, Partial<FranchiseeBill>>;
    limitCount?: number;
  }
): Promise<{
  bills: FranchiseeBill[];
  journalEntries: GLJournalEntry[];
  syncedBillsCount: number;
  paidBillsCount: number;
  awaitingBillsCount: number;
}> {
  const TARGET_FRANCHISEE_KEYWORDS = ['waterloo', 'alexandria'];

  const [franList, servicesList, allCompaniesSnap, existingBillsSnap, existingJeSnap] =
    await Promise.all([
      options?.franchisees
        ? Promise.resolve(options.franchisees)
        : db
          .collection('franchisees')
          .get()
          .then((s) => s.docs.map((d) => ({ id: d.id, ...d.data() }))),
      options?.servicesCatalog
        ? Promise.resolve(options.servicesCatalog)
        : db
          .collection('services')
          .get()
          .then((s) => s.docs.map((d) => ({ docId: d.id, ...d.data() }))),
      db
        .collection('companies')
        .select(
          'companyName',
          'company',
          'name',
          'customerName',
          'franchisee',
          'franchiseeName',
          'assignedFranchisee',
          'franchisee_id',
          'franchiseeId',
          'franchiseeInternalId',
          'customerEntityId',
          'entityId',
          'internalid',
          'internalId',
          'hasInvoiceTemplate',
          'updatedAt'
        )
        .get()
        .catch(() => null),
      db.collection('franchisee_bills').get().catch(() => null),
      db.collection('gl_journal_entries').get().catch(() => null),
    ]);

  // Resolve target franchisee IDs for Waterloo, Alexandria, Byron Bay
  const targetFranchiseeIds = new Set<string>();
  for (const f of franList as any[]) {
    const fNameLower = String(f.name || f.franchiseeName || '')
      .trim()
      .toLowerCase();
    if (TARGET_FRANCHISEE_KEYWORDS.some((kw) => fNameLower.includes(kw))) {
      if (f.id) targetFranchiseeIds.add(String(f.id).trim());
      if (f.internalId) targetFranchiseeIds.add(String(f.internalId).trim());
    }
  }

  const companyDataById = new Map<string, Record<string, any>>();
  const priorityCompanyIds: string[] = [];

  if (allCompaniesSnap) {
    for (const cDoc of allCompaniesSnap.docs) {
      const cData = cDoc.data() || {};
      companyDataById.set(cDoc.id, cData);

      const fNameLower = String(
        cData.franchisee || cData.franchiseeName || cData.assignedFranchisee || ''
      )
        .trim()
        .toLowerCase();
      const fId = String(
        cData.franchisee_id || cData.franchiseeId || cData.franchiseeInternalId || ''
      ).trim();

      if (
        TARGET_FRANCHISEE_KEYWORDS.some((kw) => fNameLower.includes(kw)) ||
        (fId && targetFranchiseeIds.has(fId)) ||
        Boolean(cData.hasInvoiceTemplate)
      ) {
        priorityCompanyIds.push(cDoc.id);
      }
    }
  }

  const invoiceDocsByPath = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

  // 1. Directly fetch all invoices under Waterloo, Alexandria, Byron Bay, and app-updated companies so none are ever missed
  const COMP_BATCH = 50;
  for (let i = 0; i < priorityCompanyIds.length; i += COMP_BATCH) {
    const chunk = priorityCompanyIds.slice(i, i + COMP_BATCH);
    await Promise.all(
      chunk.map(async (cid) => {
        const invSnap = await db
          .collection('companies')
          .doc(cid)
          .collection('invoices')
          .get()
          .catch(() => null);
        if (!invSnap || invSnap.empty) return;
        for (const d of invSnap.docs) {
          invoiceDocsByPath.set(d.ref.path, d);
        }
      })
    );
  }

  // 2. Also fetch recent / application-created invoices across the database via collectionGroup
  try {
    const [descSnap, ddMmSnap] = await Promise.all([
      db
        .collectionGroup('invoices')
        .orderBy('invoiceDate', 'desc')
        .limit(2500)
        .get()
        .catch(() => null),
      db
        .collectionGroup('invoices')
        .where('invoiceDate', '<', '2000')
        .limit(1000)
        .get()
        .catch(() => null),
    ]);
    if (descSnap) {
      for (const d of descSnap.docs) {
        if (!d.ref.path.startsWith('leads/')) {
          invoiceDocsByPath.set(d.ref.path, d);
        }
      }
    } else {
      const fallbackSnap = await db
        .collectionGroup('invoices')
        .limit(2500)
        .get()
        .catch(() => null);
      if (fallbackSnap) {
        for (const d of fallbackSnap.docs) {
          if (!d.ref.path.startsWith('leads/')) {
            invoiceDocsByPath.set(d.ref.path, d);
          }
        }
      }
    }
    if (ddMmSnap) {
      for (const d of ddMmSnap.docs) {
        if (!d.ref.path.startsWith('leads/')) {
          invoiceDocsByPath.set(d.ref.path, d);
        }
      }
    }
  } catch { }

  const primaryInvoiceDocs = Array.from(invoiceDocsByPath.values());

  // Fetch any missing parent company docs (e.g. if stored in `leads`)
  const missingParentIds: string[] = [];
  for (const docSnap of primaryInvoiceDocs) {
    const invData = docSnap.data() || {};
    const parentId = String(
      docSnap.ref.parent?.parent?.id || invData.companyId || invData.leadId || ''
    ).trim();
    if (parentId && !companyDataById.has(parentId)) {
      missingParentIds.push(parentId);
    }
  }

  const uniqueMissingIds = Array.from(new Set(missingParentIds));
  for (let i = 0; i < uniqueMissingIds.length; i += 100) {
    const chunk = uniqueMissingIds.slice(i, i + 100);
    try {
      const leadRefs = chunk.map((id) => db.collection('leads').doc(id));
      const leadSnaps = await db.getAll(...leadRefs);
      leadSnaps.forEach((ls, idx) => {
        if (ls.exists) {
          companyDataById.set(chunk[idx], ls.data() || {});
        }
      });
    } catch { }
  }

  const bills: FranchiseeBill[] = [];
  const journalEntries: GLJournalEntry[] = [];
  const seenInvoiceIds = new Set<string>();
  const validBillIds = new Set<string>();
  const validJeIds = new Set<string>();

  let syncedBillsCount = 0;
  let paidBillsCount = 0;
  let awaitingBillsCount = 0;

  let batch = db.batch();
  let batchOps = 0;

  const commitBatchIfNeeded = async (force = false) => {
    if (batchOps >= 380 || (force && batchOps > 0)) {
      await batch
        .commit()
        .catch((err) => console.warn('[Accounting Rebuild] Batch commit warning:', err));
      batch = db.batch();
      batchOps = 0;
    }
  };

  for (const docSnap of primaryInvoiceDocs) {
    const invData = docSnap.data() || {};
    const cleanId = String(
      invData.invoiceDocumentID ||
      invData.documentId ||
      invData.invoiceInternalID ||
      docSnap.id
    )
      .trim()
      .replace(/^#/, '');

    if (!cleanId || seenInvoiceIds.has(cleanId)) continue;

    const parentCompanyId = String(
      docSnap.ref.parent?.parent?.id || invData.companyId || invData.leadId || ''
    ).trim();
    const compData = companyDataById.get(parentCompanyId) || {};

    const resolvedFranName = String(
      compData.franchisee ||
      compData.franchiseeName ||
      compData.assignedFranchisee ||
      (invData.franchiseeName && !String(invData.franchiseeName).includes('UNASSIGNED')
        ? invData.franchiseeName
        : '') ||
      invData.franchisee ||
      ''
    ).trim();

    const resolvedFranId = String(
      compData.franchisee_id ||
      compData.franchiseeInternalId ||
      compData.franchiseeId ||
      (invData.franchiseeId && invData.franchiseeId !== 'UNASSIGNED'
        ? invData.franchiseeId
        : '') ||
      ''
    ).trim();

    const matchedFran = await resolveFranchiseeData(
      db,
      resolvedFranId,
      resolvedFranName,
      franList
    );

    if (isCompanyOwnedFranchisee(matchedFran, resolvedFranName)) {
      continue;
    }

    // Strictly filter to invoices created from the application with real service line items
    if (!isValidApplicationInvoiceForBill(invData, resolvedFranName, matchedFran)) {
      continue;
    }

    seenInvoiceIds.add(cleanId);

    const resolvedCustomerName = String(
      compData.companyName ||
      compData.company ||
      compData.name ||
      compData.customerName ||
      (invData.companyName && invData.companyName !== 'Customer' ? invData.companyName : '') ||
      (invData.customerName && invData.customerName !== 'Customer' ? invData.customerName : '') ||
      invData.billingAddress?.companyName ||
      (parentCompanyId ? `Customer #${parentCompanyId}` : 'Customer')
    ).trim();

    const existingBill = options?.existingBillsMap?.get(`BILL-${cleanId}`) || null;

    const { bill, accrualJournalEntry, paymentJournalEntry } =
      calculateFranchiseeBillFromInvoice({
        invoiceId: cleanId,
        invoiceData: {
          ...invData,
          id: docSnap.id,
          companyId: parentCompanyId || invData.companyId,
          customerId:
            compData.customerEntityId ||
            compData.entityId ||
            compData.internalid ||
            compData.internalId ||
            invData.customerId ||
            parentCompanyId,
          companyName: resolvedCustomerName,
          customerName: resolvedCustomerName,
          franchiseeId:
            resolvedFranId ||
            matchedFran?.internalId ||
            matchedFran?.id ||
            resolvedFranName ||
            'UNASSIGNED',
          franchiseeName:
            resolvedFranName ||
            matchedFran?.name ||
            matchedFran?.franchiseeName ||
            (resolvedFranId ? `Franchisee #${resolvedFranId}` : 'Unassigned Franchisee'),
        },
        franchiseeData: matchedFran,
        servicesCatalog: servicesList,
        existingBill,
      });

    // Only persist and display invoices that produce a genuine linked Franchisee Bill (> $0 and real service lines)
    if (!hasValidLinkedFranchiseeBill(bill)) {
      continue;
    }

    bills.push(bill);
    validBillIds.add(bill.id);
    journalEntries.push(accrualJournalEntry);
    validJeIds.add(accrualJournalEntry.id);

    if (paymentJournalEntry) {
      journalEntries.push(paymentJournalEntry);
      validJeIds.add(paymentJournalEntry.id);
    }

    batch.set(db.collection('franchisee_bills').doc(bill.id), bill, { merge: true });
    batch.set(
      db.collection('gl_journal_entries').doc(accrualJournalEntry.id),
      accrualJournalEntry,
      { merge: true }
    );
    batchOps += 2;

    const payJeRef = db.collection('gl_journal_entries').doc(`JE-PAY-${cleanId}`);
    if (paymentJournalEntry) {
      batch.set(payJeRef, paymentJournalEntry, { merge: true });
      batchOps += 1;
    } else {
      batch.delete(payJeRef);
      batchOps += 1;
    }

    syncedBillsCount += 1;
    if (bill.status === 'Paid') paidBillsCount += 1;
    else awaitingBillsCount += 1;

    await commitBatchIfNeeded(false);
  }

  // 3. Remove any stale/unlinked/header-only bills and journal entries from Firestore
  if (existingBillsSnap) {
    for (const bDoc of existingBillsSnap.docs) {
      const bData = bDoc.data() as Partial<FranchiseeBill>;
      if (!validBillIds.has(bDoc.id) || !hasValidLinkedFranchiseeBill(bData)) {
        batch.delete(bDoc.ref);
        batchOps += 1;
        await commitBatchIfNeeded(false);
      }
    }
  }

  if (existingJeSnap) {
    for (const jeDoc of existingJeSnap.docs) {
      if (!validJeIds.has(jeDoc.id)) {
        batch.delete(jeDoc.ref);
        batchOps += 1;
        await commitBatchIfNeeded(false);
      }
    }
  }

  await commitBatchIfNeeded(true);

  return {
    bills,
    journalEntries,
    syncedBillsCount,
    paidBillsCount,
    awaitingBillsCount,
  };
}

let cachedAccountingOverview: {
  coaList: ChartOfAccountDoc[];
  allBills: FranchiseeBill[];
  allJournalEntries: GLJournalEntry[];
  timestamp: number;
} | null = null;

const OVERVIEW_CACHE_TTL_MS = 600_000; // 10-minute in-memory cache for fast filter/tab navigation and instant warm loads

interface CachedCoaOverviewEntry {
  availableMonths: string[];
  glSummary: {
    totalDebits: number;
    totalCredits: number;
    trialBalanceVariance: number;
    isBalanced: boolean;
    totalAssets: number;
    totalLiabilities: number;
    totalRevenue: number;
    totalExpenses: number;
    netOperatingIncome: number;
    totalJournalEntriesCount: number;
    activeAccountsCount: number;
  };
  accountBalances: Array<
    ChartOfAccountDoc & {
      totalDebit: number;
      totalCredit: number;
      netBalance: number;
      transactionCount: number;
    }
  >;
  journalEntries: GLJournalEntry[];
  hasJournals: boolean;
  timestamp: number;
}

const cachedCoaOverviewMap = new Map<string, CachedCoaOverviewEntry>();

export function invalidateAccountingOverviewCache(): void {
  cachedAccountingOverview = null;
  cachedCoaOverviewMap.clear();
}

function synthesizeJournalEntriesFromSummaries(
  summaryDocs: FirebaseFirestore.QueryDocumentSnapshot[],
  coveredMonths?: Set<string>,
  monthFilter?: string
): GLJournalEntry[] {
  const generatedEntries: GLJournalEntry[] = [];

  for (const doc of summaryDocs) {
    const s = doc.data() || {};
    const m = /^\d{4}-\d{2}$/.test(doc.id) ? doc.id : String(s.month || doc.id).slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(m)) continue;
    if (monthFilter && monthFilter !== 'all' && m !== monthFilter) continue;
    if (coveredMonths && coveredMonths.has(m)) continue;

    const custEx = Number(s.customerInvoicedExGst || 0);
    const custGst = Number((custEx * 0.1).toFixed(2));
    const custInc = Number((custEx + custGst).toFixed(2));

    const commEx = Number(s.totalCommissionExGst || 0);
    const commGst = Number((commEx * 0.1).toFixed(2));
    const commInc = Number(s.totalCommissionIncGst || (commEx + commGst).toFixed(2));

    const paidCommInc = Number(s.paidCommissionIncGst || 0);
    const paidRatio = commInc > 0 ? Math.min(1, paidCommInc / commInc) : 0;
    const paidCustInc = Number((custInc * paidRatio).toFixed(2));

    if (custEx > 0) {
      generatedEntries.push({
        id: `JE-REV-${m}`,
        entryNumber: `JE-REV-${m}`,
        eventType: 'INVOICE_AND_BILL_RAISED',
        entryDate: `${m}-15`,
        billingMonth: m,
        linkedInvoiceId: `SUMMARY-${m}`,
        linkedBillId: `SUMMARY-BILL-${m}`,
        companyId: '',
        customerId: '',
        customerName: 'Network Customer Accounts',
        franchiseeId: 'NETWORK',
        franchiseeName: 'National Network',
        description: `Monthly Customer Invoicing Accrual (${m})`,
        status: 'Posted',
        totalDebit: custInc,
        totalCredit: custInc,
        lines: [
          {
            lineNumber: 1,
            accountCode: '1200',
            accountName: 'Accounts Receivable (Trade Debtors)',
            accountType: 'Asset',
            debit: custInc,
            credit: 0,
            memo: `Total customer billing receivables accrued for ${m}`,
          },
          {
            lineNumber: 2,
            accountCode: '4100',
            accountName: 'Postal Services Revenue',
            accountType: 'Revenue',
            debit: 0,
            credit: custEx,
            memo: `Logistics and postal services revenue recognized for ${m}`,
          },
          {
            lineNumber: 3,
            accountCode: '2200',
            accountName: 'GST Collected (Output Tax)',
            accountType: 'Liability',
            debit: 0,
            credit: custGst,
            memo: `10% Goods & Services Tax collected for ${m}`,
          },
        ],
        createdAt: `${m}-15T00:00:00Z`,
        updatedAt: new Date().toISOString(),
      });
    }

    if (commEx > 0) {
      generatedEntries.push({
        id: `JE-COM-${m}`,
        entryNumber: `JE-COM-${m}`,
        eventType: 'INVOICE_AND_BILL_RAISED',
        entryDate: `${m}-20`,
        billingMonth: m,
        linkedInvoiceId: `SUMMARY-${m}`,
        linkedBillId: `SUMMARY-BILL-${m}`,
        companyId: '',
        customerId: '',
        customerName: 'Network Customer Accounts',
        franchiseeId: 'NETWORK',
        franchiseeName: 'National Network',
        description: `Monthly Franchisee Commissions Accrual (${m})`,
        status: 'Posted',
        totalDebit: commInc,
        totalCredit: commInc,
        lines: [
          {
            lineNumber: 1,
            accountCode: '5100',
            accountName: 'Franchisee Service Commissions',
            accountType: 'Expense',
            debit: commEx,
            credit: 0,
            memo: `Franchisee commission expenses recognized for ${m}`,
          },
          {
            lineNumber: 2,
            accountCode: '2210',
            accountName: 'GST Paid / Input Tax Credit (ITC)',
            accountType: 'Liability',
            debit: commGst,
            credit: 0,
            memo: `10% GST Input Tax Credits on franchisee commissions (${m})`,
          },
          {
            lineNumber: 3,
            accountCode: '2100',
            accountName: 'Accounts Payable – Franchisee Bills',
            accountType: 'Liability',
            debit: 0,
            credit: commInc,
            memo: `Accounts Payable owed to national franchisees (${m})`,
          },
        ],
        createdAt: `${m}-20T00:00:00Z`,
        updatedAt: new Date().toISOString(),
      });
    }

    if (paidCommInc > 0 && paidCustInc > 0) {
      const setTotal = Number((paidCustInc + paidCommInc).toFixed(2));
      generatedEntries.push({
        id: `JE-SET-${m}`,
        entryNumber: `JE-SET-${m}`,
        eventType: 'CUSTOMER_PAYMENT_AND_BILL_SETTLED',
        entryDate: `${m}-28`,
        billingMonth: m,
        linkedInvoiceId: `SUMMARY-${m}`,
        linkedBillId: `SUMMARY-BILL-${m}`,
        companyId: '',
        customerId: '',
        customerName: 'Network Customer Accounts',
        franchiseeId: 'NETWORK',
        franchiseeName: 'National Network',
        description: `Customer Cash Collections & Franchisee Settlements (${m})`,
        status: 'Posted',
        totalDebit: setTotal,
        totalCredit: setTotal,
        lines: [
          {
            lineNumber: 1,
            accountCode: '1100',
            accountName: 'Operating Bank / MAAP Clearing',
            accountType: 'Asset',
            debit: paidCustInc,
            credit: 0,
            memo: `Customer payments received via MAAP & Direct EFT for ${m}`,
          },
          {
            lineNumber: 2,
            accountCode: '1200',
            accountName: 'Accounts Receivable (Trade Debtors)',
            accountType: 'Asset',
            debit: 0,
            credit: paidCustInc,
            memo: `Discharging Trade Debtors on collected customer payments (${m})`,
          },
          {
            lineNumber: 3,
            accountCode: '2100',
            accountName: 'Accounts Payable – Franchisee Bills',
            accountType: 'Liability',
            debit: paidCommInc,
            credit: 0,
            memo: `Discharging Accounts Payable on settled franchisee payouts (${m})`,
          },
          {
            lineNumber: 4,
            accountCode: '1110',
            accountName: 'Franchisee Payout Clearing',
            accountType: 'Asset',
            debit: 0,
            credit: paidCommInc,
            memo: `Commission funds disbursed to franchisee bank accounts (${m})`,
          },
        ],
        createdAt: `${m}-28T00:00:00Z`,
        updatedAt: new Date().toISOString(),
      });
    }
  }

  return generatedEntries;
}

function accumulateJournalEntryIntoBalances(
  je: Pick<GLJournalEntry, 'lines'>,
  accountBalancesMap: Map<
    string,
    ChartOfAccountDoc & {
      totalDebit: number;
      totalCredit: number;
      netBalance: number;
      transactionCount: number;
    }
  >
): void {
  for (const line of je.lines || []) {
    const code = String(line.accountCode || '').trim();
    if (!code) continue;
    let entry = accountBalancesMap.get(code);
    if (!entry) {
      entry = {
        code,
        name: line.accountName || `Account ${code}`,
        type: line.accountType || 'Revenue',
        normalBalance:
          line.accountType === 'Asset' || line.accountType === 'Expense' ? 'Debit' : 'Credit',
        category: 'Custom Account',
        description: '',
        isActive: true,
        totalDebit: 0,
        totalCredit: 0,
        netBalance: 0,
        transactionCount: 0,
      };
      accountBalancesMap.set(code, entry);
    }

    const d = Number(line.debit || 0);
    const c = Number(line.credit || 0);
    entry.totalDebit = Number((entry.totalDebit + d).toFixed(2));
    entry.totalCredit = Number((entry.totalCredit + c).toFixed(2));
    entry.transactionCount += 1;
    entry.netBalance =
      entry.normalBalance === 'Debit'
        ? Number((entry.totalDebit - entry.totalCredit).toFixed(2))
        : Number((entry.totalCredit - entry.totalDebit).toFixed(2));
  }
}

/**
 * Lightweight, streaming-safe Chart of Accounts & General Ledger overview loader.
 * Avoids loading all `franchisee_bills` into memory, preventing OOM/timeout on Cloud Run.
 */
export async function getChartOfAccountsOverview(
  db: Firestore,
  options?: {
    monthFilter?: string;
    franchiseeFilter?: string;
    includeJournals?: boolean;
    forceRefresh?: boolean;
  }
): Promise<Omit<CachedCoaOverviewEntry, 'hasJournals' | 'timestamp'>> {
  const monthFilter = (options?.monthFilter || 'all').trim();
  const franchiseeFilter = (options?.franchiseeFilter || 'all').trim();
  const includeJournals = options?.includeJournals ?? false;
  const forceRefresh = options?.forceRefresh ?? false;

  const cacheKey = `${monthFilter}::${franchiseeFilter}`;
  const cached = cachedCoaOverviewMap.get(cacheKey);
  if (
    !forceRefresh &&
    cached &&
    Date.now() - cached.timestamp < OVERVIEW_CACHE_TTL_MS &&
    (!includeJournals || cached.hasJournals)
  ) {
    return {
      availableMonths: cached.availableMonths,
      glSummary: cached.glSummary,
      accountBalances: cached.accountBalances,
      journalEntries: includeJournals ? cached.journalEntries : [],
    };
  }

  const [coaList, summariesSnap, jeCheck] = await Promise.all([
    getMergedChartOfAccounts(db),
    db.collection('franchisee_commission_summaries').get().catch(() => null),
    db.collection('gl_journal_entries').limit(1).get().catch(() => null),
  ]);

  const availableMonthsSet = new Set<string>();
  if (summariesSnap) {
    summariesSnap.docs.forEach((doc) => {
      const s = doc.data() || {};
      const m = /^\d{4}-\d{2}$/.test(doc.id) ? doc.id : String(s.month || doc.id).slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) {
        availableMonthsSet.add(m);
      }
    });
  }

  const accountBalancesMap = new Map<
    string,
    ChartOfAccountDoc & {
      totalDebit: number;
      totalCredit: number;
      netBalance: number;
      transactionCount: number;
    }
  >();

  for (const acc of coaList) {
    accountBalancesMap.set(acc.code, {
      ...acc,
      totalDebit: 0,
      totalCredit: 0,
      netBalance: 0,
      transactionCount: 0,
    });
  }

  let totalJournalEntriesCount = 0;
  let topJournalEntries: GLJournalEntry[] = [];
  const hasPersistedJEs = Boolean(jeCheck && !jeCheck.empty);

  if (hasPersistedJEs) {
    let query: FirebaseFirestore.Query = db.collection('gl_journal_entries');
    if (monthFilter !== 'all') {
      query = query.where('billingMonth', '==', monthFilter);
    }
    if (!includeJournals) {
      query = query.select('status', 'billingMonth', 'franchiseeId', 'franchiseeName', 'lines');
    }

    const collectedForDisplay: GLJournalEntry[] = [];

    await new Promise<void>((resolve, reject) => {
      const stream = query.stream() as NodeJS.ReadableStream;
      stream.on('data', (docSnap: FirebaseFirestore.QueryDocumentSnapshot) => {
        const je = { id: docSnap.id, ...(docSnap.data() as any) } as GLJournalEntry;
        if (je.status === 'Voided') return;
        if (je.billingMonth && /^\d{4}-\d{2}$/.test(je.billingMonth)) {
          availableMonthsSet.add(je.billingMonth);
        }
        if (
          franchiseeFilter !== 'all' &&
          String(je.franchiseeId) !== franchiseeFilter &&
          String(je.franchiseeName || '').toLowerCase() !== franchiseeFilter.toLowerCase()
        ) {
          return;
        }

        totalJournalEntriesCount += 1;
        accumulateJournalEntryIntoBalances(je, accountBalancesMap);

        if (includeJournals) {
          collectedForDisplay.push(je);
          if (collectedForDisplay.length > 200) {
            collectedForDisplay.sort((a, b) =>
              String(b.entryDate || b.billingMonth || '').localeCompare(
                String(a.entryDate || a.billingMonth || '')
              )
            );
            collectedForDisplay.length = 50;
          }
        }
      });
      stream.on('end', resolve);
      stream.on('error', reject);
    });

    if (includeJournals && collectedForDisplay.length > 0) {
      collectedForDisplay.sort((a, b) =>
        String(b.entryDate || b.billingMonth || '').localeCompare(
          String(a.entryDate || a.billingMonth || '')
        )
      );
      topJournalEntries = collectedForDisplay.slice(0, 50);
    }
  }

  // Fallback to pre-aggregated monthly commission summaries if gl_journal_entries is empty
  if (!hasPersistedJEs && summariesSnap && !summariesSnap.empty) {
    const synthesized = synthesizeJournalEntriesFromSummaries(
      summariesSnap.docs,
      undefined,
      monthFilter
    );
    totalJournalEntriesCount = synthesized.length;
    for (const je of synthesized) {
      accumulateJournalEntryIntoBalances(je, accountBalancesMap);
    }
    if (includeJournals) {
      topJournalEntries = synthesized
        .sort((a, b) =>
          String(b.entryDate || b.billingMonth || '').localeCompare(
            String(a.entryDate || a.billingMonth || '')
          )
        )
        .slice(0, 50);
    }
  }

  const availableMonths = Array.from(availableMonthsSet).sort((a, b) => b.localeCompare(a));
  const balancesList = Array.from(accountBalancesMap.values()).sort((a, b) =>
    a.code.localeCompare(b.code)
  );

  const sumTotalDebits = balancesList.reduce((sum, a) => sum + (a.totalDebit || 0), 0);
  const sumTotalCredits = balancesList.reduce((sum, a) => sum + (a.totalCredit || 0), 0);
  const trialBalanceVariance = Math.abs(sumTotalDebits - sumTotalCredits);

  let totalAssets = 0;
  let totalLiabilities = 0;
  let totalRevenue = 0;
  let totalExpenses = 0;

  for (const a of balancesList) {
    if (a.type === 'Asset') totalAssets += a.netBalance;
    else if (a.type === 'Liability') totalLiabilities += a.netBalance;
    else if (a.type === 'Revenue') totalRevenue += a.netBalance;
    else if (a.type === 'Expense') totalExpenses += a.netBalance;
  }

  const glSummary = {
    totalDebits: Number(sumTotalDebits.toFixed(2)),
    totalCredits: Number(sumTotalCredits.toFixed(2)),
    trialBalanceVariance: Number(trialBalanceVariance.toFixed(2)),
    isBalanced: trialBalanceVariance < 0.05,
    totalAssets: Number(totalAssets.toFixed(2)),
    totalLiabilities: Number(totalLiabilities.toFixed(2)),
    totalRevenue: Number(totalRevenue.toFixed(2)),
    totalExpenses: Number(totalExpenses.toFixed(2)),
    netOperatingIncome: Number((totalRevenue - totalExpenses).toFixed(2)),
    totalJournalEntriesCount,
    activeAccountsCount: balancesList.filter((a) => a.transactionCount > 0).length,
  };

  cachedCoaOverviewMap.set(cacheKey, {
    availableMonths,
    glSummary,
    accountBalances: balancesList,
    journalEntries: topJournalEntries,
    hasJournals: includeJournals,
    timestamp: Date.now(),
  });

  return {
    availableMonths,
    glSummary,
    accountBalances: balancesList,
    journalEntries: includeJournals ? topJournalEntries : [],
  };
}

export async function getCachedOrFreshAccountingOverview(
  db: Firestore,
  options?: { forceRefresh?: boolean }
): Promise<{
  coaList: ChartOfAccountDoc[];
  allBills: FranchiseeBill[];
  allJournalEntries: GLJournalEntry[];
  availableMonths: string[];
}> {
  const forceRefresh = options?.forceRefresh ?? false;

  if (
    !cachedAccountingOverview ||
    forceRefresh ||
    Date.now() - (cachedAccountingOverview as any).timestamp > OVERVIEW_CACHE_TTL_MS
  ) {
    const [coaList, billsSnap, jeSnap, franSnap, summariesSnap] = await Promise.all([
      getMergedChartOfAccounts(db),
      db.collection('franchisee_bills').get().catch(() => null),
      db.collection('gl_journal_entries').get().catch(() => null),
      db.collection('franchisees').get().catch(() => null),
      db.collection('franchisee_commission_summaries').get().catch(() => null),
    ]);

    const franMap = new Map<string, string>();
    if (franSnap) {
      franSnap.docs.forEach((d) => {
        const fData = d.data() || {};
        const id = String(fData.internalId || fData.id || d.id).trim();
        const name = String(fData.name || fData.franchiseeName || '').trim().toLowerCase();
        if (name && id) {
          franMap.set(name, id);
        }
      });
    }

    let allBills: FranchiseeBill[] = billsSnap
      ? billsSnap.docs.map((d) => {
        const data = d.data() as any;
        if ((!Array.isArray(data.lines) || data.lines.length === 0) && Array.isArray(data.lineItems)) {
          data.lines = data.lineItems;
        }
        const isCsv =
          data.source === 'csv_bulk_import' ||
          data.source === 'csv_import' ||
          data.source === 'csv' ||
          data.importedFromCsv === true;
        if ((!Array.isArray(data.lines) || data.lines.length === 0) && isCsv) {
          data.lines = [
            {
              lineNumber: 1,
              itemCode: 'FRANCHISEE-COMMISSION',
              itemName: data.memo || 'Franchisee Commission (CSV)',
              qty: 1,
              billLineTotalExGst: Number(data.billSubtotalExGst || 0),
              billLineGstAmount: Number(data.billGstTotal || 0),
              billLineTotalIncGst: Number(data.billTotalIncGst || 0),
              ruleExplanation: 'Imported via CSV Bill Import',
            },
          ];
        }

        // Self-heal missing/empty franchiseeId if franchiseeName is present
        if (!data.franchiseeId || String(data.franchiseeId).trim() === '' || data.franchiseeId === 'UNASSIGNED') {
          const franNameLower = String(data.franchiseeName || '').trim().toLowerCase();
          const matchedId = franMap.get(franNameLower);
          data.franchiseeId = matchedId || data.franchiseeName || '';
        }
        if (!data.franchiseeName && data.franchiseeId) {
          data.franchiseeName = data.franchiseeId;
        }

        // Ensure linkedInvoiceDocumentId is populated for display
        if (!data.linkedInvoiceDocumentId && data.linkedInvoiceId) {
          data.linkedInvoiceDocumentId = `INV${String(data.linkedInvoiceId).replace(/^INV/i, '')}`;
        }

        // Ensure invoiceDate is populated for display
        if (!data.invoiceDate && data.billDate) {
          data.invoiceDate = data.billDate;
        }

        // Ensure billingMonth is populated
        if (!data.billingMonth && (data.invoiceDate || data.billDate)) {
          data.billingMonth = String(data.invoiceDate || data.billDate).slice(0, 7);
        }

        return { id: d.id, ...data };
      })
      : [];

    let allJournalEntries: GLJournalEntry[] = jeSnap
      ? jeSnap.docs
        .map((d) => ({ id: d.id, ...(d.data() as any) }))
        .filter((je) => je.status !== 'Voided')
      : [];

    // Collect available billing months across bills, journal entries, and commission summaries
    const availableMonthsSet = new Set<string>();

    allBills.forEach((b) => {
      if (b.billingMonth && /^\d{4}-\d{2}$/.test(b.billingMonth)) {
        availableMonthsSet.add(b.billingMonth);
      }
    });

    allJournalEntries.forEach((je) => {
      if (je.billingMonth && /^\d{4}-\d{2}$/.test(je.billingMonth)) {
        availableMonthsSet.add(je.billingMonth);
      }
    });

    if (summariesSnap) {
      summariesSnap.docs.forEach((doc) => {
        const s = doc.data() || {};
        const m = /^\d{4}-\d{2}$/.test(doc.id) ? doc.id : String(s.month || doc.id).slice(0, 7);
        if (/^\d{4}-\d{2}$/.test(m)) {
          availableMonthsSet.add(m);
        }
      });
    }

    const availableMonths = Array.from(availableMonthsSet).sort((a, b) => b.localeCompare(a));

    // Self-Healing GL Generation:
    // If gl_journal_entries collection has no active journal entries,
    // synthesize accurate double-entry GL journal vouchers from individual bills and monthly commission summaries.
    if (allJournalEntries.length === 0) {
      const generatedEntries: GLJournalEntry[] = [];
      const coveredMonths = new Set<string>();

      // A. Generate from individual bills if present
      if (allBills.length > 0) {
        for (const b of allBills) {
          if (b.status === 'Voided') continue;
          const cleanInvId = String(b.linkedInvoiceId || b.id || '').replace(/^BILL-|^INV-/i, '');
          const m = b.billingMonth || String(b.billDate || b.invoiceDate || '').slice(0, 7) || '2026-10';
          const custSub = Number(Number(b.customerInvoiceSubtotalExGst || b.billSubtotalExGst || 0).toFixed(2));
          const custGst = Number(Number(b.customerInvoiceGstTotal ?? (custSub * 0.1)).toFixed(2));
          const custTot = Number((custSub + custGst).toFixed(2));
          const billSub = Number(Number(b.billSubtotalExGst || 0).toFixed(2));
          const billGst = Number(Number(b.billGstTotal ?? (billSub * 0.1)).toFixed(2));
          const billTot = Number((billSub + billGst).toFixed(2));
          const isPaid = b.status === 'Paid' || b.customerInvoiceStatus === 'Paid';

          // 1. Accrual Journal Entry for Customer Invoice & Franchisee Bill
          const accrualLines: any[] = [];
          let lineNum = 1;

          if (custTot > 0) {
            // DR Accounts Receivable (1200)
            accrualLines.push({
              lineNumber: lineNum++,
              accountCode: '1200',
              accountName: 'Accounts Receivable (Trade Debtors)',
              accountType: 'Asset',
              debit: custTot,
              credit: 0,
              memo: `Customer Invoice #${cleanInvId} raised for ${b.customerName || 'Customer'}`,
              customerName: b.customerName,
              franchiseeId: b.franchiseeId,
              franchiseeName: b.franchiseeName,
            });

            // CR Revenue (4100)
            accrualLines.push({
              lineNumber: lineNum++,
              accountCode: '4100',
              accountName: 'Postal Services Revenue',
              accountType: 'Revenue',
              debit: 0,
              credit: custSub,
              memo: `Revenue recognized on Invoice #${cleanInvId}`,
              customerName: b.customerName,
              franchiseeId: b.franchiseeId,
              franchiseeName: b.franchiseeName,
            });

            // CR GST Collected (2200)
            if (custGst > 0) {
              accrualLines.push({
                lineNumber: lineNum++,
                accountCode: '2200',
                accountName: 'GST Collected (Output Tax)',
                accountType: 'Liability',
                debit: 0,
                credit: custGst,
                memo: `10% GST on Invoice #${cleanInvId}`,
                customerName: b.customerName,
                franchiseeId: b.franchiseeId,
                franchiseeName: b.franchiseeName,
              });
            }
          }

          if (billTot > 0) {
            // DR Franchisee Commission Expense (5100)
            accrualLines.push({
              lineNumber: lineNum++,
              accountCode: '5100',
              accountName: 'Franchisee Service Commissions',
              accountType: 'Expense',
              debit: billSub,
              credit: 0,
              memo: `Commission payable on Invoice #${cleanInvId} (${b.franchiseeName})`,
              customerName: b.customerName,
              franchiseeId: b.franchiseeId,
              franchiseeName: b.franchiseeName,
            });

            // DR GST Paid / Input Tax Credit (2210)
            if (billGst > 0) {
              accrualLines.push({
                lineNumber: lineNum++,
                accountCode: '2210',
                accountName: 'GST Paid / Input Tax Credit (ITC)',
                accountType: 'Liability',
                debit: billGst,
                credit: 0,
                memo: `10% GST ITC on Franchisee Bill #${b.billNumber || b.id}`,
                customerName: b.customerName,
                franchiseeId: b.franchiseeId,
                franchiseeName: b.franchiseeName,
              });
            }

            // CR Accounts Payable - Franchisee Bills (2100)
            accrualLines.push({
              lineNumber: lineNum++,
              accountCode: '2100',
              accountName: 'Accounts Payable – Franchisee Bills',
              accountType: 'Liability',
              debit: 0,
              credit: billTot,
              memo: `Vendor Bill #${b.billNumber || b.id} payable to ${b.franchiseeName}`,
              customerName: b.customerName,
              franchiseeId: b.franchiseeId,
              franchiseeName: b.franchiseeName,
            });
          }

          const totDr = Number(accrualLines.reduce((sum, l) => sum + (l.debit || 0), 0).toFixed(2));
          const totCr = Number(accrualLines.reduce((sum, l) => sum + (l.credit || 0), 0).toFixed(2));

          if (accrualLines.length > 0 && Math.abs(totDr - totCr) < 0.05) {
            coveredMonths.add(m);
            generatedEntries.push({
              id: `JE-INV-${cleanInvId}`,
              entryNumber: `JE-INV-${cleanInvId}`,
              eventType: 'INVOICE_AND_BILL_RAISED',
              entryDate: b.invoiceDate || b.billDate || `${m}-15`,
              billingMonth: m,
              linkedInvoiceId: cleanInvId,
              linkedBillId: b.id,
              companyId: b.linkedCompanyId || '',
              customerId: b.customerId || '',
              customerName: b.customerName || 'Customer',
              franchiseeId: b.franchiseeId || '',
              franchiseeName: b.franchiseeName || 'Franchisee',
              description: `Accrual for Invoice #${cleanInvId} & Linked Bill`,
              status: 'Posted',
              totalDebit: totDr,
              totalCredit: totCr,
              lines: accrualLines,
              createdAt: b.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }

          // 2. Settlement Journal Entry if Paid
          if (isPaid && custTot > 0 && billTot > 0) {
            const payLines: any[] = [
              {
                lineNumber: 1,
                accountCode: '1100',
                accountName: 'Operating Bank / MAAP Clearing',
                accountType: 'Asset',
                debit: custTot,
                credit: 0,
                memo: `EFT/MAAP Receipt from ${b.customerName || 'Customer'} (Inv #${cleanInvId})`,
                customerName: b.customerName,
                franchiseeId: b.franchiseeId,
                franchiseeName: b.franchiseeName,
              },
              {
                lineNumber: 2,
                accountCode: '1200',
                accountName: 'Accounts Receivable (Trade Debtors)',
                accountType: 'Asset',
                debit: 0,
                credit: custTot,
                memo: `Clearing AR on settled Invoice #${cleanInvId}`,
                customerName: b.customerName,
                franchiseeId: b.franchiseeId,
                franchiseeName: b.franchiseeName,
              },
              {
                lineNumber: 3,
                accountCode: '2100',
                accountName: 'Accounts Payable – Franchisee Bills',
                accountType: 'Liability',
                debit: billTot,
                credit: 0,
                memo: `Discharging AP for Franchisee Bill #${b.billNumber || b.id}`,
                customerName: b.customerName,
                franchiseeId: b.franchiseeId,
                franchiseeName: b.franchiseeName,
              },
              {
                lineNumber: 4,
                accountCode: '1110',
                accountName: 'Franchisee Payout Clearing',
                accountType: 'Asset',
                debit: 0,
                credit: billTot,
                memo: `Franchisee commission payment disbursement to ${b.franchiseeName}`,
                customerName: b.customerName,
                franchiseeId: b.franchiseeId,
                franchiseeName: b.franchiseeName,
              },
            ];

            const payTotDr = Number(payLines.reduce((sum, l) => sum + (l.debit || 0), 0).toFixed(2));
            const payTotCr = Number(payLines.reduce((sum, l) => sum + (l.credit || 0), 0).toFixed(2));

            generatedEntries.push({
              id: `JE-PAY-${cleanInvId}`,
              entryNumber: `JE-PAY-${cleanInvId}`,
              eventType: 'CUSTOMER_PAYMENT_AND_BILL_SETTLED',
              entryDate: b.paidAt ? String(b.paidAt).slice(0, 10) : b.invoiceDate || b.billDate || `${m}-25`,
              billingMonth: m,
              linkedInvoiceId: cleanInvId,
              linkedBillId: b.id,
              companyId: b.linkedCompanyId || '',
              customerId: b.customerId || '',
              customerName: b.customerName || 'Customer',
              franchiseeId: b.franchiseeId || '',
              franchiseeName: b.franchiseeName || 'Franchisee',
              description: `Settlement of Invoice #${cleanInvId} & Franchisee Payout`,
              status: 'Posted',
              totalDebit: payTotDr,
              totalCredit: payTotCr,
              lines: payLines,
              createdAt: b.paidAt || b.createdAt || new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            });
          }
        }
      }

      // B. For all months in summariesSnap (or any month not covered by individual bills),
      // synthesize double-entry GL journal vouchers from franchisee_commission_summaries:
      if (summariesSnap && !summariesSnap.empty) {
        generatedEntries.push(
          ...synthesizeJournalEntriesFromSummaries(summariesSnap.docs, coveredMonths)
        );
      }

      allJournalEntries = generatedEntries;
    }

    cachedAccountingOverview = {
      coaList,
      allBills,
      allJournalEntries,
      availableMonths,
      timestamp: Date.now(),
    } as any;
  }

  return cachedAccountingOverview as any;
}

/**
 * Computes net invoice balance and canonical status when combining Customer Payments and Credit Memos.
 */
export function resolveInvoiceCreditAndPaymentStatus(params: {
  invoiceTotalIncGst: number;
  amountPaidTotal: number;
  creditAmountTotalIncGst: number;
  isVoided?: boolean;
}): {
  netInvoiceTotalIncGst: number;
  amountRemaining: number;
  status: 'Open' | 'Partially Paid' | 'Paid' | 'Credited' | 'Partially Credited' | 'Voided';
  accountingPaid: boolean;
} {
  const total = Number((params.invoiceTotalIncGst || 0).toFixed(2));
  const paid = Number((params.amountPaidTotal || 0).toFixed(2));
  const credited = Number((params.creditAmountTotalIncGst || 0).toFixed(2));

  const netInvoiceTotalIncGst = Number(Math.max(0, total - credited).toFixed(2));
  const amountRemaining = Number(Math.max(0, total - paid - credited).toFixed(2));

  if (params.isVoided) {
    return {
      netInvoiceTotalIncGst,
      amountRemaining: 0,
      status: 'Voided',
      accountingPaid: false,
    };
  }

  if (credited > 0 && credited >= total - 0.01 && paid <= 0.01) {
    return {
      netInvoiceTotalIncGst: 0,
      amountRemaining: 0,
      status: 'Credited',
      accountingPaid: false,
    };
  }

  if (amountRemaining <= 0.01 && total > 0) {
    return {
      netInvoiceTotalIncGst,
      amountRemaining: 0,
      status: 'Paid',
      accountingPaid: true,
    };
  }

  if (paid > 0.01) {
    return {
      netInvoiceTotalIncGst,
      amountRemaining,
      status: 'Partially Paid',
      accountingPaid: false,
    };
  }

  if (credited > 0.01) {
    return {
      netInvoiceTotalIncGst,
      amountRemaining,
      status: 'Partially Credited',
      accountingPaid: false,
    };
  }

  return {
    netInvoiceTotalIncGst: total,
    amountRemaining: total,
    status: 'Open',
    accountingPaid: false,
  };
}

/**
 * Builds the double-entry GL Journal Entry for an applied Customer Credit Memo (AR reduction).
 */
export function buildCreditMemoJournalEntry(params: {
  creditMemoDocId: string;
  creditMemoNumber: string;
  creditDate: string;
  creditMonth: string;
  linkedInvoiceId: string;
  linkedBillId: string;
  companyId: string;
  customerId: string;
  customerName: string;
  franchiseeId: string;
  franchiseeName: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
  lines?: CustomerCreditMemoLine[];
}): GLJournalEntry {
  const now = new Date().toISOString();
  const lines: GLJournalLine[] = [];

  if (Array.isArray(params.lines) && params.lines.length > 0) {
    const groupedDebits = new Map<string, { accountCode: string; accountName: string; accountType: 'Asset' | 'Liability' | 'Equity' | 'Revenue' | 'Expense'; amount: number }>();
    for (const line of params.lines) {
      const lineAmt = Number(line.amountExGst || 0);
      if (Math.abs(lineAmt) < 0.001) continue;
      const resolved = resolveServiceAccountingCodes({ itemName: line.itemName });
      const code = line.revenueAccountCode || resolved.revenueAccountCode || '4100';
      const coa = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === code);
      const accountName = coa?.name || line.revenueAccountName || resolved.revenueAccountName || 'Postal Services Revenue';
      const accountType = coa?.type || 'Revenue';
      const existing = groupedDebits.get(code);
      if (existing) {
        existing.amount = Number((existing.amount + lineAmt).toFixed(2));
      } else {
        groupedDebits.set(code, { accountCode: code, accountName, accountType, amount: Number(lineAmt.toFixed(2)) });
      }
    }

    for (const grp of groupedDebits.values()) {
      lines.push({
        lineNumber: lines.length + 1,
        accountCode: grp.accountCode,
        accountName: grp.accountName,
        accountType: grp.accountType,
        debit: grp.amount,
        credit: 0,
        memo: `Credit Memo ${params.creditMemoNumber} (${grp.accountName}) (Inv #${params.linkedInvoiceId})`,
        companyId: params.companyId,
        customerName: params.customerName,
        franchiseeId: params.franchiseeId,
        franchiseeName: params.franchiseeName,
      });
    }
  }

  if (lines.length === 0) {
    lines.push({
      lineNumber: 1,
      accountCode: '4100',
      accountName: 'Postal Services Revenue',
      accountType: 'Revenue',
      debit: Number(params.amountExGst.toFixed(2)),
      credit: 0,
      memo: `Credit Memo ${params.creditMemoNumber} revenue reversal (Inv #${params.linkedInvoiceId})`,
      companyId: params.companyId,
      customerName: params.customerName,
      franchiseeId: params.franchiseeId,
      franchiseeName: params.franchiseeName,
    });
  }

  if (params.gstAmount > 0.005) {
    lines.push({
      lineNumber: lines.length + 1,
      accountCode: '2200',
      accountName: 'GST Collected',
      accountType: 'Liability',
      debit: Number(params.gstAmount.toFixed(2)),
      credit: 0,
      memo: `Credit Memo ${params.creditMemoNumber} GST reversal`,
      companyId: params.companyId,
      customerName: params.customerName,
    });
  }
  lines.push({
    lineNumber: lines.length + 1,
    accountCode: '1200',
    accountName: 'Accounts Receivable',
    accountType: 'Asset',
    debit: 0,
    credit: Number(params.amountIncGst.toFixed(2)),
    memo: `Credit Memo ${params.creditMemoNumber} applied to Inv #${params.linkedInvoiceId}`,
    companyId: params.companyId,
    customerName: params.customerName,
    franchiseeId: params.franchiseeId,
    franchiseeName: params.franchiseeName,
  });

  const totDr = Number(lines.reduce((s, l) => s + l.debit, 0).toFixed(2));
  const totCr = Number(lines.reduce((s, l) => s + l.credit, 0).toFixed(2));
  const entryId = `JE-${params.creditMemoDocId}`;

  return {
    id: entryId,
    entryNumber: entryId,
    eventType: 'CREDIT_MEMO_APPLIED',
    entryDate: params.creditDate,
    billingMonth: params.creditMonth,
    linkedInvoiceId: params.linkedInvoiceId,
    linkedBillId: params.linkedBillId,
    companyId: params.companyId,
    customerId: params.customerId,
    customerName: params.customerName,
    franchiseeId: params.franchiseeId,
    franchiseeName: params.franchiseeName,
    description: `Customer Credit Memo ${params.creditMemoNumber} applied to Invoice #${params.linkedInvoiceId}`,
    status: 'Posted',
    totalDebit: totDr,
    totalCredit: totCr,
    lines,
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Builds the double-entry GL Journal Entry for an applied Franchisee Bill Credit (AP reduction).
 */
export function buildBillCreditJournalEntry(params: {
  billCreditDocId: string;
  billCreditNumber: string;
  creditDate: string;
  creditMonth: string;
  linkedInvoiceId: string;
  linkedBillId: string;
  companyId: string;
  customerId: string;
  customerName: string;
  franchiseeId: string;
  franchiseeName: string;
  amountExGst: number;
  gstAmount: number;
  amountIncGst: number;
}): GLJournalEntry {
  const now = new Date().toISOString();
  const lines: GLJournalLine[] = [
    {
      lineNumber: 1,
      accountCode: '2100',
      accountName: 'Accounts Payable - Franchisees',
      accountType: 'Liability',
      debit: Number(params.amountIncGst.toFixed(2)),
      credit: 0,
      memo: `Bill Credit ${params.billCreditNumber} reducing AP on ${params.linkedBillId}`,
      franchiseeId: params.franchiseeId,
      franchiseeName: params.franchiseeName,
      customerName: params.customerName,
    },
    {
      lineNumber: 2,
      accountCode: '5100',
      accountName: 'Franchisee Service Commissions',
      accountType: 'Expense',
      debit: 0,
      credit: Number(params.amountExGst.toFixed(2)),
      memo: `Bill Credit ${params.billCreditNumber} commission reversal`,
      franchiseeId: params.franchiseeId,
      franchiseeName: params.franchiseeName,
    },
  ];
  if (params.gstAmount > 0.005) {
    lines.push({
      lineNumber: 3,
      accountCode: '2210',
      accountName: 'GST Paid (Input Tax Credit)',
      accountType: 'Asset',
      debit: 0,
      credit: Number(params.gstAmount.toFixed(2)),
      memo: `Bill Credit ${params.billCreditNumber} GST reversal`,
      franchiseeId: params.franchiseeId,
      franchiseeName: params.franchiseeName,
    });
  }

  const totDr = Number(lines.reduce((s, l) => s + l.debit, 0).toFixed(2));
  const totCr = Number(lines.reduce((s, l) => s + l.credit, 0).toFixed(2));
  const entryId = `JE-${params.billCreditDocId}`;

  return {
    id: entryId,
    entryNumber: entryId,
    eventType: 'BILL_CREDIT_APPLIED',
    entryDate: params.creditDate,
    billingMonth: params.creditMonth,
    linkedInvoiceId: params.linkedInvoiceId,
    linkedBillId: params.linkedBillId,
    companyId: params.companyId,
    customerId: params.customerId,
    customerName: params.customerName,
    franchiseeId: params.franchiseeId,
    franchiseeName: params.franchiseeName,
    description: `Franchisee Bill Credit ${params.billCreditNumber} applied to ${params.linkedBillId}`,
    status: 'Posted',
    totalDebit: totDr,
    totalCredit: totCr,
    lines,
    createdAt: now,
    updatedAt: now,
  };
}


