import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { FranchiseeBill } from '../src/lib/accounting-types';
import { invalidateAccountingOverviewCache } from '../src/lib/accounting-server';

const db = getFirestore(adminApp);

const INVOICE_PURGE_PATCH = {
  linkedBillId: FieldValue.delete(),
  linkedBillNumber: FieldValue.delete(),
  linkedBillStatus: FieldValue.delete(),
  billStatus: FieldValue.delete(),
  linkedBillSubtotalExGst: FieldValue.delete(),
  linkedBillGstTotal: FieldValue.delete(),
  linkedBillTotalIncGst: FieldValue.delete(),
  franchisorRetainedExGst: FieldValue.delete(),
  franchisorEffectiveMarginPercent: FieldValue.delete(),
  franchiseeCommissionRateSnapshot: FieldValue.delete(),
  arAccountCode: FieldValue.delete(),
  apAccountCode: FieldValue.delete(),
  lastAccountingSyncAt: FieldValue.delete(),
};

// CLI Arguments
const args = process.argv.slice(2);
const isApply = args.includes('--apply');
const isDryRun = !isApply;

async function main() {
  console.log('================================================================');
  console.log('🧹 PURGE AUTOMATED-CASCADE FRANCHISEE BILLS & INVOICE FIELDS');
  console.log(`   Mode: ${isDryRun ? '🔍 DRY RUN (Preview only, no changes will be deleted)' : '⚡ LIVE APPLY (Deleting cascade bills, GL entries & clearing invoice subcollections)'}`);
  console.log('================================================================\n');

  console.log('1. Reading all documents in franchisee_bills...');
  const billsSnap = await db.collection('franchisee_bills').get();
  console.log(`   Total documents in franchisee_bills: ${billsSnap.size}`);

  const keepCsvBills: Array<{ id: string; billNumber: string; franchiseeName?: string }> = [];
  const keepAppBills: Array<{ id: string; billNumber: string; franchiseeName?: string }> = [];
  const purgeBills: Array<{
    id: string;
    billNumber: string;
    linkedInvoiceId?: string;
    linkedCompanyId?: string;
    linkedInvoiceDocId?: string;
    franchiseeName?: string;
  }> = [];

  const ambiguousDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];

  for (const doc of billsSnap.docs) {
    const data = doc.data() as Partial<FranchiseeBill>;
    const isCsv =
      data.source === 'csv_bulk_import' ||
      data.source === 'csv_import' ||
      (data as any).importedFromCsv === true;

    const isApp =
      data.source === 'prospectplus_app' ||
      (data as any).appCreated === true;

    if (isCsv) {
      keepCsvBills.push({
        id: doc.id,
        billNumber: data.billNumber || doc.id,
        franchiseeName: data.franchiseeName,
      });
    } else if (isApp) {
      keepAppBills.push({
        id: doc.id,
        billNumber: data.billNumber || doc.id,
        franchiseeName: data.franchiseeName,
      });
    } else if (data.source === 'legacy_cascade') {
      purgeBills.push({
        id: doc.id,
        billNumber: data.billNumber || doc.id,
        linkedInvoiceId: data.linkedInvoiceId,
        linkedCompanyId: data.linkedCompanyId,
        linkedInvoiceDocId: (data as any).linkedInvoiceDocId,
        franchiseeName: data.franchiseeName,
      });
    } else {
      ambiguousDocs.push(doc);
    }
  }

  console.log(`   Initial triage: ${keepCsvBills.length} CSV bills, ${keepAppBills.length} App bills, ${ambiguousDocs.length} ambiguous bills to verify...`);

  // Verify ambiguous bills against parent customer invoices
  if (ambiguousDocs.length > 0) {
    const lookups: Array<{
      billDoc: FirebaseFirestore.QueryDocumentSnapshot;
      ref: FirebaseFirestore.DocumentReference;
    }> = [];

    for (const bDoc of ambiguousDocs) {
      const bData = bDoc.data() as Partial<FranchiseeBill>;
      const compId = bData.linkedCompanyId || bData.customerId;
      const invId = (bData as any).linkedInvoiceDocId || bData.linkedInvoiceId;

      if (compId && invId) {
        const invRef = db.collection('companies').doc(String(compId)).collection('invoices').doc(String(invId));
        lookups.push({ billDoc: bDoc, ref: invRef });
      } else {
        purgeBills.push({
          id: bDoc.id,
          billNumber: bData.billNumber || bDoc.id,
          linkedInvoiceId: bData.linkedInvoiceId,
          franchiseeName: bData.franchiseeName,
        });
      }
    }

    const CHUNK = 100;
    for (let i = 0; i < lookups.length; i += CHUNK) {
      const chunk = lookups.slice(i, i + CHUNK);
      const snaps = await db.getAll(...chunk.map((c) => c.ref));

      for (let j = 0; j < chunk.length; j++) {
        const { billDoc } = chunk[j];
        const bData = billDoc.data() as Partial<FranchiseeBill>;
        const invSnap = snaps[j];

        let isAppCreated = false;
        if (invSnap && invSnap.exists) {
          const invData = invSnap.data() || {};
          if (
            invData.createdByUser ||
            invData.createdBy ||
            invData.source === 'prospectplus_app' ||
            invData.appCreated === true
          ) {
            isAppCreated = true;
          }
        }

        if (isAppCreated) {
          keepAppBills.push({
            id: billDoc.id,
            billNumber: bData.billNumber || billDoc.id,
            franchiseeName: bData.franchiseeName,
          });
          if (isApply) {
            await billDoc.ref.update({ source: 'prospectplus_app' }).catch(() => null);
          }
        } else {
          purgeBills.push({
            id: billDoc.id,
            billNumber: bData.billNumber || billDoc.id,
            linkedInvoiceId: bData.linkedInvoiceId,
            linkedCompanyId: bData.linkedCompanyId,
            linkedInvoiceDocId: (bData as any).linkedInvoiceDocId,
            franchiseeName: bData.franchiseeName,
          });
        }
      }
    }
  }

  const keepBillIdSet = new Set<string>([
    ...keepCsvBills.map((b) => b.id),
    ...keepAppBills.map((b) => b.id),
  ]);

  console.log('\n================================================================');
  console.log('📊 PURGE TRIAGE SUMMARY:');
  console.log(`   Total Bills Examined:            ${billsSnap.size}`);
  console.log(`   ✅ Retained (CSV-imported):       ${keepCsvBills.length}`);
  console.log(`   ✅ Retained (ProspectPlus App):   ${keepAppBills.length}`);
  console.log(`   🗑️  Targeted for Purge (Cascade):  ${purgeBills.length}`);
  console.log('================================================================\n');

  console.log('2. Scanning all company invoices for linked cascade bill fields...');
  const invSnap = await db
    .collectionGroup('invoices')
    .select('linkedBillId', 'linkedBillNumber')
    .get();

  const invoicesToClean: FirebaseFirestore.DocumentReference[] = [];
  for (const doc of invSnap.docs) {
    const data = doc.data();
    const lId = data.linkedBillId;
    if (lId && !keepBillIdSet.has(lId)) {
      invoicesToClean.push(doc.ref);
    }
  }
  console.log(`   Found ${invoicesToClean.length} customer invoice documents with cascade bill fields to clear.\n`);

  if (isDryRun) {
    console.log('ℹ️  This was a DRY RUN. No records were deleted.');
    console.log('   To permanently delete these cascade bills, run:');
    console.log('   npx tsx scripts/purge-auto-cascade-bills.ts --apply\n');
    return;
  }

  // Live Apply: Step A - Delete Bills & Journal Entries
  console.log(`⚡ Step A: Deleting ${purgeBills.length} cascade bills and linked journal entries...`);

  let batch = db.batch();
  let batchOps = 0;
  let deletedBillsCount = 0;
  let deletedJournalEntriesCount = 0;

  for (let i = 0; i < purgeBills.length; i++) {
    const bill = purgeBills[i];

    // Delete bill doc
    batch.delete(db.collection('franchisee_bills').doc(bill.id));
    batchOps++;
    deletedBillsCount++;

    // Delete linked journal entries
    if (bill.linkedInvoiceId) {
      batch.delete(db.collection('gl_journal_entries').doc(`JE-INV-${bill.linkedInvoiceId}`));
      batchOps++;
      deletedJournalEntriesCount++;

      batch.delete(db.collection('gl_journal_entries').doc(`JE-PAY-${bill.linkedInvoiceId}`));
      batchOps++;
      deletedJournalEntriesCount++;
    }

    if (batchOps >= 380 || i === purgeBills.length - 1) {
      await batch.commit();
      process.stdout.write(`\r   Bills deleted: ${deletedBillsCount}/${purgeBills.length}...`);
      batch = db.batch();
      batchOps = 0;
    }
  }
  console.log('\n   ✅ Cascade bills and journal entries deleted successfully.');

  // Live Apply: Step B - Clean invoice documents
  console.log(`\n⚡ Step B: Clearing linkedBill fields on ${invoicesToClean.length} customer invoice documents...`);
  let cleanedInvoicesCount = 0;
  batch = db.batch();
  batchOps = 0;

  for (let i = 0; i < invoicesToClean.length; i++) {
    batch.update(invoicesToClean[i], INVOICE_PURGE_PATCH);
    batchOps++;
    cleanedInvoicesCount++;

    if (batchOps >= 380 || i === invoicesToClean.length - 1) {
      await batch.commit();
      process.stdout.write(`\r   Invoices cleaned: ${cleanedInvoicesCount}/${invoicesToClean.length}...`);
      batch = db.batch();
      batchOps = 0;
    }
  }
  console.log('\n   ✅ Customer invoice subcollection fields cleared successfully.');

  // Step C - Invalidate cache
  invalidateAccountingOverviewCache();

  console.log('\n================================================================');
  console.log('🎉 PURGE AND CLEANUP COMPLETE!');
  console.log(`   Deleted ${deletedBillsCount} automated-cascade bills.`);
  console.log(`   Deleted ${deletedJournalEntriesCount} associated GL journal entries.`);
  console.log(`   Cleaned ${cleanedInvoicesCount} customer invoice documents.`);
  console.log(`   Retained ${keepCsvBills.length} CSV bills and ${keepAppBills.length} ProspectPlus App bills.`);
  console.log('   Accounting overview cache successfully invalidated.');
  console.log('================================================================\n');
}

main().catch((err) => {
  console.error('Fatal error during purge:', err);
  process.exit(1);
});
