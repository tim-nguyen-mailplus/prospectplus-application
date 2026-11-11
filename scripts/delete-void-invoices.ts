import * as fs from 'fs';
import * as path from 'path';
import * as XLSX from 'xlsx';
import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { deleteLinkedBillAndLedgerForInvoice } from '../src/lib/accounting-server';

const db = getFirestore(adminApp);

// CLI Arguments
const args = process.argv.slice(2);
const isApply = args.includes('--apply');
const isDryRun = !isApply;

const fileArg = args.find((a) => a.startsWith('--file='));
const filePath = fileArg
  ? fileArg.split('=').slice(1).join('=')
  : '/Users/ankithravindran/Downloads/IM invoices need to be void.xlsx';

interface TargetInvoice {
  internalId: string;
  documentNumber?: string;
  rowIndex: number;
}

interface MatchedInvoice {
  path: string;
  docId: string;
  internalId: string;
  documentNumber: string;
  companyId: string;
  invoiceDate?: string;
  invoiceTotal?: string;
  invoiceStatus?: string;
  ref: FirebaseFirestore.DocumentReference;
}

async function main() {
  console.log('================================================================');
  console.log('🗑️  VOID INVOICES CLEANUP: Delete Invoice Subcollection Documents');
  console.log(`   File: ${filePath}`);
  console.log(`   Mode: ${isDryRun ? '🔍 DRY RUN (Preview only, no changes written)' : '⚡ LIVE APPLY (Deleting from Firestore)'}`);
  console.log('================================================================\n');

  if (!fs.existsSync(filePath)) {
    console.error(`❌ Error: Excel file not found at: ${filePath}`);
    process.exit(1);
  }

  // 1. Read Excel file
  console.log('📖 Reading Excel file...');
  const workbook = XLSX.readFile(filePath);
  const sheetName = workbook.SheetNames[0];
  const worksheet = workbook.Sheets[sheetName];
  const rawRows: any[] = XLSX.utils.sheet_to_json(worksheet, { defval: '' });

  console.log(`   Found sheet "${sheetName}" with ${rawRows.length} data rows.`);

  const targetsByInternalId = new Map<string, TargetInvoice>();
  const targetsByDocNum = new Map<string, TargetInvoice>();

  rawRows.forEach((row, idx) => {
    // Look for variations of "Internal ID" header
    const internalId = String(
      row['Internal ID'] ??
      row['internalid'] ??
      row['InternalId'] ??
      row['internal_id'] ??
      ''
    ).trim();

    // Look for variations of "Document Number" header
    const documentNumber = String(
      row['Document Number'] ??
      row['documentnumber'] ??
      row['DocumentNumber'] ??
      row['docNum'] ??
      ''
    ).trim();

    if (internalId && internalId !== 'Internal ID') {
      const target: TargetInvoice = {
        internalId,
        documentNumber: documentNumber || undefined,
        rowIndex: idx + 2, // 1-based index including header
      };
      targetsByInternalId.set(internalId, target);
      if (documentNumber) {
        targetsByDocNum.set(documentNumber, target);
      }
    }
  });

  console.log(`🎯 Unique target Internal IDs in Excel: ${targetsByInternalId.size}`);
  if (targetsByInternalId.size === 0) {
    console.log('⚠️  No valid Internal IDs found in the Excel sheet. Exiting.');
    return;
  }

  // 2. Scan collectionGroup('invoices')
  console.log('\n🔎 Scanning Firestore collectionGroup("invoices") for matches...');
  const t0 = Date.now();
  const stream = db
    .collectionGroup('invoices')
    .select(
      'invoiceInternalID',
      'invoiceDocumentID',
      'invoiceTotal',
      'invoiceDate',
      'invoiceStatus',
      'companyId'
    )
    .stream();

  const matchedInvoices: MatchedInvoice[] = [];
  const matchedInternalIds = new Set<string>();
  let scannedCount = 0;

  for await (const chunk of stream) {
    const docSnap = chunk as unknown as FirebaseFirestore.QueryDocumentSnapshot;
    scannedCount++;

    const docId = docSnap.id;
    const data = docSnap.data() || {};
    const invInternalId = String(data.invoiceInternalID ?? '').trim();
    const invDocNum = String(data.invoiceDocumentID ?? '').trim();

    // Match if doc ID or stored internal ID or document number matches
    const matchedTarget =
      targetsByInternalId.get(docId) ||
      (invInternalId ? targetsByInternalId.get(invInternalId) : undefined) ||
      (invDocNum ? targetsByDocNum.get(invDocNum) : undefined);

    if (matchedTarget) {
      const parentPath = docSnap.ref.parent.parent?.path || '';
      const companyId = String(docSnap.ref.parent.parent?.id || data.companyId || 'unknown');
      const resolvedInternalId = matchedTarget.internalId;

      matchedInvoices.push({
        path: docSnap.ref.path,
        docId,
        internalId: resolvedInternalId,
        documentNumber: invDocNum || matchedTarget.documentNumber || '',
        companyId,
        invoiceDate: data.invoiceDate,
        invoiceTotal: data.invoiceTotal,
        invoiceStatus: data.invoiceStatus,
        ref: docSnap.ref,
      });

      matchedInternalIds.add(resolvedInternalId);
    }

    if (scannedCount % 25000 === 0) {
      const elapsed = ((Date.now() - t0) / 1000).toFixed(1);
      console.log(`   ...scanned ${scannedCount.toLocaleString()} invoices (${elapsed}s, matched ${matchedInvoices.length} so far)`);
    }
  }

  const scanDuration = ((Date.now() - t0) / 1000).toFixed(1);
  console.log(`\n✅ Scan completed in ${scanDuration}s across ${scannedCount.toLocaleString()} total invoices.`);
  console.log(`🎯 Matched ${matchedInvoices.length} Firestore invoice documents for ${matchedInternalIds.size} target Internal IDs.`);

  // Check for any missing targets
  const missingInternalIds = Array.from(targetsByInternalId.keys()).filter(
    (id) => !matchedInternalIds.has(id)
  );

  if (missingInternalIds.length > 0) {
    console.log(`\n⚠️  The following ${missingInternalIds.length} Internal IDs from Excel were NOT found in Firestore:`);
    missingInternalIds.slice(0, 10).forEach((id) => console.log(`   - Internal ID: ${id}`));
    if (missingInternalIds.length > 10) {
      console.log(`   ...and ${missingInternalIds.length - 10} more.`);
    }
  }

  // 3. Print sample matches
  console.log('\n📋 Sample Matched Invoices:');
  matchedInvoices.slice(0, 5).forEach((inv, i) => {
    console.log(`   ${i + 1}. Doc ID: ${inv.docId} | Doc Num: ${inv.documentNumber} | Company: ${inv.companyId} | Path: ${inv.path}`);
  });

  // 4. Perform Deletions (if --apply)
  if (isDryRun) {
    console.log('\n================================================================');
    console.log(`ℹ️  DRY RUN SUMMARY:`);
    console.log(`   - Excel Rows Read: ${rawRows.length}`);
    console.log(`   - Target Internal IDs: ${targetsByInternalId.size}`);
    console.log(`   - Matching Firestore Documents to Delete: ${matchedInvoices.length}`);
    console.log('\n👉 To execute the deletion in Firestore, run:');
    console.log(`   npx tsx --env-file=.env.local scripts/delete-void-invoices.ts --apply`);
    console.log('================================================================\n');
    return;
  }

  console.log('\n⚡ Deleting matched invoice documents from Firestore...');
  const deleteStartTime = Date.now();
  let deletedCount = 0;
  let errorCount = 0;

  for (let i = 0; i < matchedInvoices.length; i++) {
    const item = matchedInvoices[i];
    try {
      // Use recursiveDelete to also wipe any nested subcollections (e.g. line items) if present
      await db.recursiveDelete(item.ref);

      // Also clean up any linked Franchisee Bill and GL Journal Entries if present
      await deleteLinkedBillAndLedgerForInvoice(db, item.internalId);
      if (item.documentNumber && item.documentNumber !== item.internalId) {
        await deleteLinkedBillAndLedgerForInvoice(db, item.documentNumber);
      }

      deletedCount++;
      if (deletedCount % 20 === 0 || deletedCount === matchedInvoices.length) {
        console.log(`   Deleted ${deletedCount} of ${matchedInvoices.length} invoices...`);
      }
    } catch (err: any) {
      errorCount++;
      console.error(`   ❌ Failed to delete ${item.path}:`, err?.message || err);
    }
  }

  const deleteDuration = ((Date.now() - deleteStartTime) / 1000).toFixed(1);

  console.log('\n================================================================');
  console.log('🎉 DELETION COMPLETE');
  console.log(`   - Successfully deleted: ${deletedCount} invoices in ${deleteDuration}s`);
  if (errorCount > 0) {
    console.log(`   - Errors encountered: ${errorCount}`);
  }
  console.log('================================================================\n');
}

main().catch((err) => {
  console.error('Fatal error during invoice cleanup script:', err);
  process.exit(1);
});

