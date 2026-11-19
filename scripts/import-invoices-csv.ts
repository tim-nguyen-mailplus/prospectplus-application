/**
 * Standalone High-Throughput Ingestion Script for Customer Invoices & Line Items
 *
 * Reads 200k+ row NetSuite CSV exports using Node.js streaming (PapaParse stream),
 * groups rows into invoices with their line items, and commits them in batches
 * into Firestore subcollections:
 *
 *   companies/{Customer Internal ID}/invoices/{Document Number}
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/import-invoices-csv.ts \
 *     --file="/Users/ankithravindran/Downloads/ProspectPlusSyncUpdateInvoicesResults809.csv" \
 *     --dry-run
 *
 * Flags:
 *   --file=<path>       Path to CSV file (defaults to download path or docs/)
 *   --dry-run           Parse & validate without writing to Firestore
 *   --limit=<N>         Stop after importing N invoices (for testing)
 *   --batch-size=<N>    Number of invoices per batch commit (default: 300)
 */

import fs from 'fs';
import path from 'path';
import Papa from 'papaparse';
import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  GroupedInvoiceImportPayload,
  LEGACY_LINE_ITEM_FIELDS_TO_CLEAR,
  formatInvoiceLineItem,
  normalizeInvoiceDate,
  normalizeInvoiceDueDate,
  normalizeInvoicePaidDate,
  resolveInvoiceIsPaid,
  normalizeInvoiceType,
  buildInvoiceDocumentPayload
} from '../src/lib/invoice-import-helper';

const db = getFirestore(adminApp);

// Parse CLI flags
const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');
const skipDbCheck = args.includes('--skip-db-check') || args.includes('--offline');

const fileArg = args.find((a) => a.startsWith('--file='));
const limitArg = args.find((a) => a.startsWith('--limit='));
const batchSizeArg = args.find((a) => a.startsWith('--batch-size='));

const defaultPath = '/Users/ankithravindran/Downloads/ProspectPlusSyncUpdateInvoicesResults809.csv';
const filePath = fileArg ? fileArg.split('=')[1] : defaultPath;
const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : Infinity;
const BATCH_SIZE = batchSizeArg ? parseInt(batchSizeArg.split('=')[1], 10) : 300;

async function processInvoiceBatch(
  invoices: GroupedInvoiceImportPayload[],
  companyCache: Map<string, { exists: boolean; docId: string; data: any }>
): Promise<{ imported: number; updated: number; skipped: { customerId: string; docNum: string; reason: string }[] }> {
  if (invoices.length === 0) return { imported: 0, updated: 0, skipped: [] };

  if (skipDbCheck) {
    return {
      imported: invoices.length,
      updated: 0,
      skipped: []
    };
  }

  const skipped: { customerId: string; docNum: string; reason: string }[] = [];
  let imported = 0;
  let updated = 0;

  // 1. Resolve Company Existence
  const uncachedCompanyIds = Array.from(
    new Set(
      invoices
        .map((inv) => inv.customerInternalId)
        .filter((id) => !companyCache.has(id))
    )
  );

  // Batch fetch uncached company documents
  for (let i = 0; i < uncachedCompanyIds.length; i += 100) {
    const chunk = uncachedCompanyIds.slice(i, i + 100);
    const refs = chunk.map((id) => db.collection('companies').doc(id));
    const snaps = await db.getAll(...refs);

    for (let j = 0; j < snaps.length; j++) {
      const snap = snaps[j];
      const custId = chunk[j];
      if (snap.exists) {
        companyCache.set(custId, { exists: true, docId: snap.id, data: snap.data() || {} });
      }
    }
  }

  // Fallback query for uncached IDs not found by direct doc ID
  for (const custId of uncachedCompanyIds) {
    if (!companyCache.has(custId)) {
      try {
        let q = await db.collection('companies').where('internalid', '==', custId).limit(1).get();
        if (q.empty && !isNaN(Number(custId))) {
          q = await db.collection('companies').where('internalid', '==', Number(custId)).limit(1).get();
        }
        if (q.empty) {
          q = await db.collection('companies').where('internalId', '==', custId).limit(1).get();
        }

        if (!q.empty) {
          const found = q.docs[0];
          companyCache.set(custId, { exists: true, docId: found.id, data: found.data() || {} });
        } else {
          companyCache.set(custId, { exists: false, docId: custId, data: null });
        }
      } catch {
        companyCache.set(custId, { exists: false, docId: custId, data: null });
      }
    }
  }

  // 2. Filter into valid and skipped
  const validInvoices: {
    inv: GroupedInvoiceImportPayload;
    targetDocId: string;
    companyDocId: string;
    companyData: any;
    docRef: FirebaseFirestore.DocumentReference;
  }[] = [];

  for (const inv of invoices) {
    const companyInfo = companyCache.get(inv.customerInternalId);
    if (!companyInfo || !companyInfo.exists) {
      skipped.push({
        customerId: inv.customerInternalId,
        docNum: inv.documentNumber,
        reason: 'Company does not exist in CRM database'
      });
      continue;
    }

    // User Requirement: Document ID needs to be the Internal ID from the column of the CSV.
    const targetDocId = String(inv.docId || inv.invoiceInternalId || inv.documentNumber).trim();
    const docRef = db
      .collection('companies')
      .doc(companyInfo.docId)
      .collection('invoices')
      .doc(targetDocId);

    validInvoices.push({
      inv,
      targetDocId,
      companyDocId: companyInfo.docId,
      companyData: companyInfo.data,
      docRef
    });
  }

  if (isDryRun) {
    return {
      imported: validInvoices.length,
      updated: 0,
      skipped
    };
  }

  // 3. Batch check existing invoices in chunks of 100
  // Check both target docRef (Internal ID) and alternate docRef (Document Number)
  // so any historical duplicate created under Document Number is merged and the old document deleted.
  const refsToCheck: FirebaseFirestore.DocumentReference[] = [];
  for (const item of validInvoices) {
    refsToCheck.push(item.docRef);
    const internalId = String(item.inv.invoiceInternalId || '').trim();
    const docNum = String(item.inv.documentNumber || '').trim();
    
    // Check Document Number as alternate path if it differs from targetDocId
    if (docNum && docNum !== item.targetDocId) {
      const altRef = db
        .collection('companies')
        .doc(item.companyDocId)
        .collection('invoices')
        .doc(docNum);
      refsToCheck.push(altRef);
    }
    // Check internalId as alternate path if it differs from targetDocId
    if (internalId && internalId !== item.targetDocId) {
      const altRef2 = db
        .collection('companies')
        .doc(item.companyDocId)
        .collection('invoices')
        .doc(internalId);
      refsToCheck.push(altRef2);
    }
  }

  const existingInvoicesMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  for (let i = 0; i < refsToCheck.length; i += 100) {
    const chunk = refsToCheck.slice(i, i + 100);
    const snaps = await db.getAll(...chunk);

    for (const snap of snaps) {
      existingInvoicesMap.set(snap.ref.path, snap);
    }
  }

  // 4. Two-phase batch commit writes (max 400 operations per Firestore batch)
  const resolvedItems = validInvoices.map((item) => {
    const { inv, targetDocId, companyDocId, companyData, docRef } = item;
    const internalId = String(inv.invoiceInternalId || '').trim();
    const docNum = String(inv.documentNumber || '').trim();

    const existingSnap = existingInvoicesMap.get(docRef.path);

    const altDocNumPath = docNum && docNum !== targetDocId
      ? db.collection('companies').doc(companyDocId).collection('invoices').doc(docNum).path
      : null;
    const altDocNumSnap = altDocNumPath ? existingInvoicesMap.get(altDocNumPath) : null;

    const altInternalPath = internalId && internalId !== targetDocId
      ? db.collection('companies').doc(companyDocId).collection('invoices').doc(internalId).path
      : null;
    const altInternalSnap = altInternalPath ? existingInvoicesMap.get(altInternalPath) : null;

    const hasDirectDoc = Boolean(existingSnap && existingSnap.exists);
    const hasAltDocNum = Boolean(altDocNumSnap && altDocNumSnap.exists);
    const hasAltInternal = Boolean(altInternalSnap && altInternalSnap.exists);
    const isUpdate = hasDirectDoc || hasAltDocNum || hasAltInternal;

    const existingData = {
      ...(hasAltInternal ? altInternalSnap!.data() || {} : {}),
      ...(hasAltDocNum ? altDocNumSnap!.data() || {} : {}),
      ...(hasDirectDoc ? existingSnap!.data() || {} : {})
    };

    return {
      inv,
      companyData,
      docRef,
      altDocNumSnap,
      altInternalSnap,
      hasDirectDoc,
      hasAltDocNum,
      hasAltInternal,
      isUpdate,
      existingData
    };
  });

  // Phase A: Clear existing line items on existing invoices & delete duplicate docs
  const clearFieldsMap: Record<string, any> = {
    lastUpdatedAt: FieldValue.serverTimestamp()
  };
  for (const field of LEGACY_LINE_ITEM_FIELDS_TO_CLEAR) {
    clearFieldsMap[field] = FieldValue.delete();
  }

  let clearBatch = db.batch();
  let clearBatchCount = 0;

  for (const entry of resolvedItems) {
    if (entry.hasAltDocNum && entry.altDocNumSnap) {
      clearBatch.delete(entry.altDocNumSnap.ref);
      clearBatchCount++;
      if (clearBatchCount >= 400) {
        await clearBatch.commit();
        clearBatch = db.batch();
        clearBatchCount = 0;
      }
    }

    if (entry.hasAltInternal && entry.altInternalSnap) {
      clearBatch.delete(entry.altInternalSnap.ref);
      clearBatchCount++;
      if (clearBatchCount >= 400) {
        await clearBatch.commit();
        clearBatch = db.batch();
        clearBatchCount = 0;
      }
    }

    if (entry.hasDirectDoc) {
      clearBatch.update(entry.docRef, clearFieldsMap);
      clearBatchCount++;
      if (clearBatchCount >= 400) {
        await clearBatch.commit();
        clearBatch = db.batch();
        clearBatchCount = 0;
      }
    }
  }

  if (clearBatchCount > 0) {
    await clearBatch.commit();
  }

  // Phase B: Reimport new line items and updated invoice metadata
  let currentBatch = db.batch();
  let currentBatchCount = 0;

  for (const entry of resolvedItems) {
    const { inv, companyData, docRef, isUpdate, existingData } = entry;
    const payload = buildInvoiceDocumentPayload(inv, existingData, companyData);

    if (isUpdate) {
      payload.lastUpdatedAt = FieldValue.serverTimestamp();
      currentBatch.set(docRef, payload, { merge: true });
      updated++;
    } else {
      payload.createdAt = FieldValue.serverTimestamp();
      payload.lastUpdatedAt = FieldValue.serverTimestamp();
      currentBatch.set(docRef, payload);
      imported++;
    }

    currentBatchCount++;

    if (currentBatchCount >= 400) {
      await currentBatch.commit();
      currentBatch = db.batch();
      currentBatchCount = 0;
    }
  }

  if (currentBatchCount > 0) {
    await currentBatch.commit();
  }

  return { imported, updated, skipped };
}

async function main() {
  console.log('================================================================');
  console.log('📦 PROSPECTPLUS INVOICES & LINE ITEMS BULK INGESTION');
  console.log(`   Source CSV: ${filePath}`);
  console.log(`   Mode: ${isDryRun ? '🔍 DRY RUN (Simulation only)' : '⚡ LIVE APPLY (Writing to Firestore)'}`);
  if (limit < Infinity) console.log(`   Limit: First ${limit} invoices`);
  console.log('================================================================\n');

  if (!fs.existsSync(filePath)) {
    console.error(`❌ Error: CSV file not found at: ${filePath}`);
    process.exit(1);
  }

  const startTime = Date.now();
  let totalRowsRead = 0;
  let totalInvoicesCreated = 0;
  let totalInvoicesUpdated = 0;
  let totalInvoicesSkipped = 0;

  const companyCache = new Map<string, { exists: boolean; docId: string; data: any }>();
  const activeInvoiceMap = new Map<string, GroupedInvoiceImportPayload>();
  let completedInvoicesBatch: GroupedInvoiceImportPayload[] = [];
  let currentInvoiceKey = '';

  const allSkippedRecords: { customerId: string; docNum: string; reason: string }[] = [];

  const stream = fs.createReadStream(filePath);
  let dueDateColIndex = -1;
  let paidDateColIndex = -1;

  await new Promise<void>((resolve, reject) => {
    Papa.parse(stream, {
      header: false,
      skipEmptyLines: true,
      step: async (results, parser) => {
        totalRowsRead++;

        if (totalRowsRead === 1) {
          const headerRow = (results.data as string[]).map((h) => String(h || '').trim().toLowerCase());
          dueDateColIndex = headerRow.findIndex(
            (h) =>
              h === 'due date' ||
              h === 'duedate' ||
              h === 'invoice due date' ||
              h === 'payment due date' ||
              h === 'invoice duedate' ||
              h === 'due_date'
          );
          paidDateColIndex = headerRow.findIndex(
            (h) =>
              h === 'paid date' ||
              h === 'paiddate' ||
              h === 'date paid' ||
              h === 'paid at' ||
              h === 'paidat' ||
              h === 'payment date' ||
              h === 'paid_date' ||
              h === 'date_paid'
          );
          return;
        }

        const row = results.data as string[];
        if (!Array.isArray(row) || row.length < 8) return;

        const customerInternalId = String(row[0] || '').trim();
        const entityId = String(row[1] || '').trim();
        const companyName = String(row[2] || '').trim();
        const franchiseeName = String(row[3] || '').trim();
        const invoiceInternalId = String(row[5] || '').trim();
        const rawDate = String(row[6] || '').trim();
        const documentNumber = String(row[7] || '').trim();
        const invoiceType = String(row[8] || '').trim();
        const invoiceStatus = String(row[13] || '').trim();
        const rawDueDate =
          dueDateColIndex !== -1 && row[dueDateColIndex]
            ? String(row[dueDateColIndex] || '').trim()
            : row.length > 14
            ? String(row[14] || '').trim()
            : '';
        const rawPaidDate =
          paidDateColIndex !== -1 && row[paidDateColIndex]
            ? String(row[paidDateColIndex] || '').trim()
            : row.length > 15
            ? String(row[15] || '').trim()
            : '';

        if (!customerInternalId || !documentNumber) return;

        const groupKey = `${customerInternalId}::${documentNumber}`;
        const lineItem = formatInvoiceLineItem(row);

        if (currentInvoiceKey && currentInvoiceKey !== groupKey) {
          // Finished an invoice, push it to completed batch
          const prevInv = activeInvoiceMap.get(currentInvoiceKey);
          if (prevInv) {
            completedInvoicesBatch.push(prevInv);
            activeInvoiceMap.delete(currentInvoiceKey);
          }
        }

        currentInvoiceKey = groupKey;

        if (!activeInvoiceMap.has(groupKey)) {
          const { isoDate } = normalizeInvoiceDate(rawDate);
          const isoDueDate = rawDueDate ? normalizeInvoiceDueDate(rawDueDate) : null;
          const isoPaidDate = rawPaidDate ? normalizeInvoicePaidDate(rawPaidDate) : null;
          const isPaid = resolveInvoiceIsPaid(invoiceStatus, isoPaidDate || rawPaidDate);

          activeInvoiceMap.set(groupKey, {
            customerInternalId,
            documentNumber,
            invoiceInternalId,
            rawDate,
            invoiceDate: isoDate,
            rawDueDate: rawDueDate || undefined,
            dueDate: isoDueDate || undefined,
            invoiceDueDate: isoDueDate || undefined,
            rawPaidDate: rawPaidDate || undefined,
            paidDate: isoPaidDate || undefined,
            paidAt: isoPaidDate || undefined,
            isPaid,
            invoiceType: normalizeInvoiceType(invoiceType),
            invoiceStatus: invoiceStatus || 'Paid In Full',
            companyName,
            customerName: companyName,
            franchiseeName,
            entityId,
            items: [lineItem]
          });
        } else {
          const existing = activeInvoiceMap.get(groupKey)!;
          existing.items.push(lineItem);
          if (!existing.rawDueDate && rawDueDate) {
            existing.rawDueDate = rawDueDate;
            const normDue = normalizeInvoiceDueDate(rawDueDate);
            existing.dueDate = normDue || undefined;
            existing.invoiceDueDate = normDue || undefined;
          }
          if (!existing.rawPaidDate && rawPaidDate) {
            existing.rawPaidDate = rawPaidDate;
            const normPaid = normalizeInvoicePaidDate(rawPaidDate);
            existing.paidDate = normPaid || undefined;
            existing.paidAt = normPaid || undefined;
          }
          if (!existing.isPaid) {
            existing.isPaid = resolveInvoiceIsPaid(
              invoiceStatus || existing.invoiceStatus,
              existing.paidDate || rawPaidDate
            );
          }
          if (invoiceType) {
            const norm = normalizeInvoiceType(invoiceType);
            if (!existing.invoiceType || (existing.invoiceType === 'Service' && norm !== 'Service')) {
              existing.invoiceType = norm;
            }
          }
        }

        // If batch reaches threshold, pause stream and commit to Firestore
        if (completedInvoicesBatch.length >= BATCH_SIZE) {
          parser.pause();

          const toProcess = [...completedInvoicesBatch];
          completedInvoicesBatch = [];

          try {
            const res = await processInvoiceBatch(toProcess, companyCache);
            totalInvoicesCreated += res.imported;
            totalInvoicesUpdated += res.updated;
            totalInvoicesSkipped += res.skipped.length;
            allSkippedRecords.push(...res.skipped);

            const elapsedSec = ((Date.now() - startTime) / 1000).toFixed(1);
            console.log(
              `  [${elapsedSec}s] Processed ${totalRowsRead.toLocaleString()} rows | ` +
              `Invoices: ${totalInvoicesCreated.toLocaleString()} imported, ` +
              `${totalInvoicesUpdated.toLocaleString()} updated, ` +
              `${totalInvoicesSkipped.toLocaleString()} skipped`
            );

            if ((totalInvoicesCreated + totalInvoicesUpdated + totalInvoicesSkipped) >= limit) {
              parser.abort();
              resolve();
              return;
            }

            parser.resume();
          } catch (err) {
            parser.abort();
            reject(err);
          }
        }
      },
      complete: async () => {
        // Flush remaining active invoice and completed batch
        if (currentInvoiceKey && activeInvoiceMap.has(currentInvoiceKey)) {
          completedInvoicesBatch.push(activeInvoiceMap.get(currentInvoiceKey)!);
          activeInvoiceMap.delete(currentInvoiceKey);
        }

        if (completedInvoicesBatch.length > 0) {
          try {
            const res = await processInvoiceBatch(completedInvoicesBatch, companyCache);
            totalInvoicesCreated += res.imported;
            totalInvoicesUpdated += res.updated;
            totalInvoicesSkipped += res.skipped.length;
            allSkippedRecords.push(...res.skipped);
          } catch (err) {
            return reject(err);
          }
        }

        resolve();
      },
      error: (err) => reject(err)
    });
  });

  const totalTimeSec = ((Date.now() - startTime) / 1000).toFixed(1);
  console.log('\n================================================================');
  console.log('✅ INVOICES INGESTION COMPLETE');
  console.log(`   Total Rows Read:      ${totalRowsRead.toLocaleString()}`);
  console.log(`   New Invoices Created: ${totalInvoicesCreated.toLocaleString()}`);
  console.log(`   Invoices Updated:     ${totalInvoicesUpdated.toLocaleString()}`);
  console.log(`   Invoices Skipped:     ${totalInvoicesSkipped.toLocaleString()}`);
  console.log(`   Total Time Elapsed:   ${totalTimeSec}s`);
  console.log('================================================================\n');

  if (allSkippedRecords.length > 0) {
    const skippedPath = path.join(process.cwd(), 'skipped_invoices_report.json');
    fs.writeFileSync(skippedPath, JSON.stringify(allSkippedRecords.slice(0, 1000), null, 2));
    console.log(`⚠️ Skipped record samples (first 1,000) saved to: ${skippedPath}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Fatal import error:', err);
    process.exit(1);
  });
