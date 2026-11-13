/**
 * Standalone High-Throughput Ingestion Script for Franchisee Bills (Vendor Bills)
 *
 * Reads high-volume CSV exports using Node.js streaming (PapaParse stream),
 * groups rows into bills by Bill Document Number, resolves parent customer invoices,
 * persists the bills into root `franchisee_bills`, and updates parent invoices with linked bill info.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/import-bills-csv.ts \
 *     --file="/path/to/franchisee_bills.csv" \
 *     --dry-run
 *
 * Flags:
 *   --file=<path>       Path to CSV file
 *   --dry-run           Parse & validate without writing to Firestore
 *   --limit=<N>         Stop after processing N bills (for testing)
 *   --batch-size=<N>    Number of bills per batch commit (default: 200)
 */

import fs from 'fs';
import path from 'path';
import Papa from 'papaparse';
import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  GroupedBillImportPayload,
  groupCsvRowsIntoBills,
  autoDetectBillColumnMappings,
  BillColumnMapping,
  STANDARD_BILL_FIELDS,
  cleanInvoiceNumber
} from '../src/lib/bill-import-helper';

const db = getFirestore(adminApp);

// Parse CLI flags
const args = process.argv.slice(2);
const isDryRun = args.includes('--dry-run');

const fileArg = args.find((a) => a.startsWith('--file='));
const limitArg = args.find((a) => a.startsWith('--limit='));
const batchSizeArg = args.find((a) => a.startsWith('--batch-size='));

const filePath = fileArg ? fileArg.split('=')[1] : '';
const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : Infinity;
const BATCH_SIZE = batchSizeArg ? parseInt(batchSizeArg.split('=')[1], 10) : 200;

if (!filePath) {
  console.log(`
Usage:
  npx tsx --env-file=.env.local scripts/import-bills-csv.ts --file=<path> [options]

Options:
  --file=<path>       Path to the CSV file (Required)
  --dry-run           Validate and group without writing to Firestore
  --limit=<N>         Process up to N bills only
  --batch-size=<N>    Batch size for writes (default: 200)
`);
  process.exit(1);
}

const resolvedPath = path.resolve(process.cwd(), filePath);
if (!fs.existsSync(resolvedPath)) {
  console.error(`Error: File not found at ${resolvedPath}`);
  process.exit(1);
}

async function runCliImport() {
  console.log('='.repeat(70));
  console.log('🚀 MAILPLUS FRANCHISEE BILLS BULK INGESTION CLI');
  console.log('='.repeat(70));
  console.log(`📁 Target File : ${resolvedPath}`);
  console.log(`⚙️  Mode        : ${isDryRun ? 'DRY-RUN (No database writes)' : 'LIVE IMPORT'}`);
  console.log(`📦 Batch Size  : ${BATCH_SIZE}`);
  if (limit !== Infinity) console.log(`🛑 Limit       : ${limit} bills`);
  console.log('-'.repeat(70));

  const stream = fs.createReadStream(resolvedPath);
  let detectedHeaders: string[] = [];
  let columnMappings: BillColumnMapping = {};
  const accumulatedRows: any[] = [];
  let totalRowsRead = 0;

  console.log('⏳ Streaming and parsing CSV file...');

  await new Promise<void>((resolve, reject) => {
    Papa.parse(stream, {
      header: true,
      skipEmptyLines: true,
      chunk: (results) => {
        if (detectedHeaders.length === 0) {
          detectedHeaders = (results.meta.fields || []).map((h) => h.trim());
          columnMappings = autoDetectBillColumnMappings(detectedHeaders);
          console.log(`📋 Detected ${detectedHeaders.length} headers.`);
          console.log('🔗 Field Mappings:');
          for (const [key, header] of Object.entries(columnMappings)) {
            console.log(`   • ${key} -> "${header}"`);
          }
        }
        totalRowsRead += results.data.length;
        accumulatedRows.push(...(results.data as any[]));
        process.stdout.write(`\r📊 Parsed rows: ${totalRowsRead}...`);
      },
      complete: () => {
        console.log(`\n✅ Finished reading ${totalRowsRead} rows.`);
        resolve();
      },
      error: (err) => {
        reject(err);
      }
    });
  });

  // Verify mandatory mappings
  const requiredFields = STANDARD_BILL_FIELDS.filter((f) => f.required);
  const missing = requiredFields.filter((f) => !columnMappings[f.key]);
  if (missing.length > 0) {
    console.error(`\n❌ Error: Missing mandatory column mappings: ${missing.map((m) => m.label).join(', ')}`);
    process.exit(1);
  }

  // Group rows into distinct bills
  console.log('🔄 Grouping rows into bill documents...');
  let groupedBills = groupCsvRowsIntoBills(accumulatedRows, columnMappings);
  console.log(`✅ Compiled ${groupedBills.length} distinct bills from ${accumulatedRows.length} rows.`);

  if (limit !== Infinity && groupedBills.length > limit) {
    console.log(`✂️  Limiting to first ${limit} bills.`);
    groupedBills = groupedBills.slice(0, limit);
  }

  if (isDryRun) {
    console.log('\n🔍 [DRY-RUN] Sample 3 Grouped Bills:');
    console.dir(groupedBills.slice(0, 3), { depth: null });
    console.log(`\n🎉 Dry run completed successfully! Total bills ready for import: ${groupedBills.length}`);
    return;
  }

  // Live Import: Process in batches
  console.log('\n🚀 Starting Firestore resolution and writes...');
  let totalImported = 0;
  let totalUpdated = 0;
  let totalLinked = 0;
  const unmatchedList: Array<{ bill: string; invoice: string; reason: string }> = [];

  for (let i = 0; i < groupedBills.length; i += BATCH_SIZE) {
    const chunk = groupedBills.slice(i, i + BATCH_SIZE);
    const batchNum = Math.floor(i / BATCH_SIZE) + 1;
    const totalBatches = Math.ceil(groupedBills.length / BATCH_SIZE);

    process.stdout.write(`\r⏳ Processing batch ${batchNum}/${totalBatches} (${chunk.length} bills)...`);

    let currentBatch = db.batch();
    let batchOps = 0;

    for (const bill of chunk) {
      const rawInvDocNum = String(bill.invoiceDocumentNumber || bill.invoiceInternalId || '').trim();
      const invDocNum = cleanInvoiceNumber(rawInvDocNum);
      const cleanInvId = invDocNum.replace(/^INV/i, '');
      const billId = `BILL-${cleanInvId}`;

      // Search for invoice
      let matchedDoc: FirebaseFirestore.DocumentSnapshot | null = null;
      let compDocId = '';

      if (bill.customerInternalId) {
        const custId = String(bill.customerInternalId).trim();
        const candRef = db.collection('companies').doc(custId).collection('invoices').doc(invDocNum);
        const candSnap = await candRef.get();
        if (candSnap.exists) {
          matchedDoc = candSnap;
          compDocId = custId;
        }
      }

      if (!matchedDoc) {
        // Query collectionGroup
        let qSnap = await db
          .collectionGroup('invoices')
          .where('documentNumber', '==', invDocNum)
          .limit(1)
          .get();

        if (qSnap.empty && rawInvDocNum !== invDocNum) {
          qSnap = await db
            .collectionGroup('invoices')
            .where('documentNumber', '==', rawInvDocNum)
            .limit(1)
            .get();
        }

        if (qSnap.empty && cleanInvId !== invDocNum) {
          qSnap = await db
            .collectionGroup('invoices')
            .where('documentNumber', '==', `INV${cleanInvId}`)
            .limit(1)
            .get();
        }

        if (qSnap.empty) {
          qSnap = await db
            .collectionGroup('invoices')
            .where('invoiceDocumentID', '==', invDocNum)
            .limit(1)
            .get();
        }

        if (!qSnap.empty) {
          matchedDoc = qSnap.docs[0];
          const parts = matchedDoc.ref.path.split('/');
          compDocId = parts[0] === 'companies' && parts[1] ? parts[1] : '';
        }
      }

      if (matchedDoc) {
        const invData = matchedDoc.data() || {};
        const billDocRef = db.collection('franchisee_bills').doc(billId);

        const existingBillSnap = await billDocRef.get();
        const isExisting = existingBillSnap.exists;
        const existingData = isExisting ? existingBillSnap.data() || {} : {};

        const billRecord: any = {
          id: billId,
          billNumber: bill.billDocumentNumber || billId,
          billInternalId: bill.billInternalId || existingData.billInternalId || null,
          linkedInvoiceId: cleanInvId,
          linkedInvoiceDocumentId: invDocNum,
          linkedInvoiceDocId: matchedDoc.id,
          linkedCompanyId: compDocId,
          customerId: String(bill.customerInternalId || invData.customerInternalId || compDocId),
          customerName: String(bill.companyName || invData.companyName || ''),
          franchiseeId: bill.franchiseeId || invData.franchiseeId || existingData.franchiseeId || '',
          franchiseeName: String(bill.franchiseeName || invData.franchisee || ''),
          billingMonth: bill.billDate ? bill.billDate.slice(0, 7) : '',
          billDate: bill.billDate || existingData.billDate || new Date().toISOString().slice(0, 10),
          dueDate: bill.dueDate || existingData.dueDate || null,
          billSubtotalExGst: bill.subtotalExGst,
          customerInvoiceSubtotalExGst: bill.customerInvoiceSubtotalExGst || bill.subtotalExGst,
          franchisorRetainedExGst: bill.franchisorRetainedExGst || 0,
          billGstTotal: bill.gstTotal,
          billTotalIncGst: bill.totalIncGst,
          status: bill.billStatus || existingData.status || 'Open',
          source: 'cli_bulk_import',
          lineItems: bill.lineItems || existingData.lineItems || [],
          updatedAt: FieldValue.serverTimestamp()
        };

        if (isExisting) {
          billRecord.createdAt = existingData.createdAt || FieldValue.serverTimestamp();
          if (existingData.paidAt) billRecord.paidAt = existingData.paidAt;
          totalUpdated++;
        } else {
          billRecord.createdAt = FieldValue.serverTimestamp();
          totalImported++;
        }

        currentBatch.set(billDocRef, billRecord, { merge: true });
        batchOps++;

        // Decoupled Storage (Option 1): Store only lightweight foreign key pointer on invoice
        const invoicePatch: any = {
          linkedBillId: billId,
          lastUpdatedAt: FieldValue.serverTimestamp()
        };
        if (bill.franchiseeId && !invData.franchiseeId) {
          invoicePatch.franchiseeId = bill.franchiseeId;
        }
        if (bill.franchiseeName && !invData.franchiseeName && !invData.franchisee) {
          invoicePatch.franchiseeName = bill.franchiseeName;
        }

        currentBatch.set(matchedDoc.ref, invoicePatch, { merge: true });
        batchOps++;

        totalLinked++;
      } else {
        unmatchedList.push({
          bill: bill.billDocumentNumber,
          invoice: invDocNum,
          reason: `Invoice '${invDocNum}' not found in database`
        });
      }

      if (batchOps >= 400) {
        await currentBatch.commit();
        currentBatch = db.batch();
        batchOps = 0;
      }
    }

    if (batchOps > 0) {
      await currentBatch.commit();
    }
  }

  console.log('\n\n' + '='.repeat(70));
  console.log('🏁 INGESTION COMPLETE');
  console.log('='.repeat(70));
  console.log(`📄 CSV Rows Read     : ${accumulatedRows.length}`);
  console.log(`📦 Bills Compiled    : ${groupedBills.length}`);
  console.log(`✅ New Bills Created : ${totalImported}`);
  console.log(`🔄 Existing Updated  : ${totalUpdated}`);
  console.log(`🔗 Invoices Linked   : ${totalLinked}`);
  console.log(`⚠️  Unmatched Invoices: ${unmatchedList.length}`);
  if (unmatchedList.length > 0) {
    console.log('\nSample Unmatched Invoices:');
    console.table(unmatchedList.slice(0, 10));
  }
}

runCliImport().catch((err) => {
  console.error('\n❌ Fatal Ingestion Error:', err);
  process.exit(1);
});

