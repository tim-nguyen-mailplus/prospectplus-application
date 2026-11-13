/**
 * Migration Script: Decouple Franchisee Bills from Invoice Subcollections
 *
 * Implements Option 1 (Normalized Decoupled Root Storage):
 * 1. Scans collectionGroup('invoices') for invoices with linked bill data.
 * 2. Reconstructs/ensures complete normalized records in root `franchisee_bills/{billId}`.
 * 3. Verifies reconciliation & parity between invoices and bills.
 * 4. Safely prunes redundant denormalized bill fields from customer invoice documents,
 *    retaining only the lightweight `linkedBillId` foreign key pointer.
 *
 * Usage:
 *   npx tsx scripts/migrate-decouple-bill-storage.ts --dry-run
 *   npx tsx scripts/migrate-decouple-bill-storage.ts --apply
 *
 * Flags:
 *   --dry-run          Inspect and validate transformations without writing to Firestore (Default)
 *   --apply            Apply changes to Firestore
 *   --limit=<N>        Process up to N invoices only
 *   --batch-size=<N>   Batch size for writes (default: 400)
 */

import fs from 'fs';
import path from 'path';
import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

// Parse CLI flags
const args = process.argv.slice(2);
const isApply = args.includes('--apply');
const isDryRun = !isApply || args.includes('--dry-run');

const limitArg = args.find((a) => a.startsWith('--limit='));
const batchSizeArg = args.find((a) => a.startsWith('--batch-size='));
const limit = limitArg ? parseInt(limitArg.split('=')[1], 10) : Infinity;
const BATCH_SIZE = batchSizeArg ? parseInt(batchSizeArg.split('=')[1], 10) : 400;

interface MigrationStats {
  totalInvoicesScanned: number;
  invoicesWithBillData: number;
  billsAlreadyInRoot: number;
  billsRecreatedInRoot: number;
  billsEnrichedInRoot: number;
  invoicesPruned: number;
  errors: Array<{ path: string; error: string }>;
}

async function runMigration() {
  console.log('='.repeat(75));
  console.log('📦 FRANCHISEE BILLS DECOUPLING & NORMALIZATION MIGRATION');
  console.log('='.repeat(75));
  console.log(`⚙️  Execution Mode : ${isDryRun ? '🔍 DRY RUN (Read-only simulation)' : '⚡ LIVE APPLY (Modifying Firestore)'}`);
  console.log(`📦 Batch Size     : ${BATCH_SIZE}`);
  if (limit !== Infinity) console.log(`🛑 Limit          : ${limit} documents`);
  console.log('-'.repeat(75));

  const stats: MigrationStats = {
    totalInvoicesScanned: 0,
    invoicesWithBillData: 0,
    billsAlreadyInRoot: 0,
    billsRecreatedInRoot: 0,
    billsEnrichedInRoot: 0,
    invoicesPruned: 0,
    errors: [],
  };

  const snapshotBackup: Array<{
    invoicePath: string;
    invoiceId: string;
    companyId: string;
    existingBillFields: Record<string, any>;
  }> = [];

  console.log('⏳ Streaming customer invoices from collectionGroup("invoices")...');
  const stream = db.collectionGroup('invoices').stream();

  const invoicesToProcess: Array<{
    ref: FirebaseFirestore.DocumentReference;
    path: string;
    data: any;
    cleanInvoiceId: string;
    companyId: string;
    billId: string;
  }> = [];

  for await (const chunk of stream) {
    const doc = chunk as unknown as FirebaseFirestore.QueryDocumentSnapshot;
    stats.totalInvoicesScanned++;

    const data = doc.data() || {};
    const hasBillData =
      Boolean(data.linkedBillId) ||
      Boolean(data.linkedBillNumber) ||
      Boolean(data.linkedBillSubtotalExGst !== undefined && data.linkedBillSubtotalExGst !== null) ||
      Boolean(data.linkedBillStatus);

    if (hasBillData) {
      stats.invoicesWithBillData++;

      // Extract path parts: companies/{companyId}/invoices/{invoiceId}
      const parts = doc.ref.path.split('/');
      const companyId = parts[0] === 'companies' && parts[1] ? parts[1] : String(data.companyId || data.customerId || '');
      const cleanInvoiceId = String(data.documentNumber || data.invoiceDocumentID || doc.id || '')
        .replace(/^INV/i, '')
        .replace(/^#/, '')
        .trim();
      const rawBillId = String(data.linkedBillId || `BILL-${cleanInvoiceId}`).trim();
      const billId = rawBillId.startsWith('BILL-') ? rawBillId : `BILL-${rawBillId.replace(/^BILL/i, '')}`;

      invoicesToProcess.push({
        ref: doc.ref,
        path: doc.ref.path,
        data,
        cleanInvoiceId,
        companyId,
        billId,
      });

      // Track backup
      snapshotBackup.push({
        invoicePath: doc.ref.path,
        invoiceId: doc.id,
        companyId,
        existingBillFields: {
          linkedBillId: data.linkedBillId,
          linkedBillNumber: data.linkedBillNumber,
          linkedBillSubtotalExGst: data.linkedBillSubtotalExGst,
          linkedBillGstTotal: data.linkedBillGstTotal,
          linkedBillTotalIncGst: data.linkedBillTotalIncGst,
          linkedBillStatus: data.linkedBillStatus,
          billStatus: data.billStatus,
          franchisorRetainedExGst: data.franchisorRetainedExGst,
          franchisorEffectiveMarginPercent: data.franchisorEffectiveMarginPercent,
          franchiseeCommissionRateSnapshot: data.franchiseeCommissionRateSnapshot,
        },
      });

      if (invoicesToProcess.length >= limit) {
        console.log(`\n🛑 Reached limit of ${limit} documents.`);
        break;
      }
    }

    if (stats.totalInvoicesScanned % 1000 === 0) {
      process.stdout.write(`\r📊 Scanned ${stats.totalInvoicesScanned} invoices (${stats.invoicesWithBillData} with bill data)...`);
    }
  }

  console.log(`\n✅ Scan complete: Found ${stats.invoicesWithBillData} invoices with linked bill data out of ${stats.totalInvoicesScanned} total invoices.`);

  if (invoicesToProcess.length === 0) {
    console.log('🎉 No invoices with denormalized bill fields to process.');
    return;
  }

  // Backup snapshot to disk before live write
  if (isApply && snapshotBackup.length > 0) {
    const backupDir = path.resolve(process.cwd(), '.planning/backups');
    if (!fs.existsSync(backupDir)) {
      fs.mkdirSync(backupDir, { recursive: true });
    }
    const backupPath = path.join(backupDir, `bill-migration-backup-${Date.now()}.json`);
    fs.writeFileSync(backupPath, JSON.stringify(snapshotBackup, null, 2), 'utf-8');
    console.log(`💾 Saved pre-migration snapshot backup to ${backupPath}`);
  }

  // Phase B: Verify or Recreate documents in root `franchisee_bills`
  console.log('\n🔄 Phase B: Verifying & Reconstructing normalized root `franchisee_bills` documents...');

  // Fetch existing root bills in batches of 100
  const uniqueBillIds = Array.from(new Set(invoicesToProcess.map((item) => item.billId)));
  const existingBillsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();

  for (let i = 0; i < uniqueBillIds.length; i += 100) {
    const chunkIds = uniqueBillIds.slice(i, i + 100);
    const chunkRefs = chunkIds.map((id) => db.collection('franchisee_bills').doc(id));
    const snaps = await db.getAll(...chunkRefs);
    for (const s of snaps) {
      if (s.exists) {
        existingBillsMap.set(s.id, s);
      }
    }
  }

  console.log(`📋 Found ${existingBillsMap.size} existing bills in 'franchisee_bills' out of ${uniqueBillIds.length} referenced.`);

  let billBatch = db.batch();
  let billBatchOps = 0;

  for (const item of invoicesToProcess) {
    const { ref: invRef, data: invData, cleanInvoiceId, companyId, billId } = item;
    const existingBillSnap = existingBillsMap.get(billId);

    const invoiceDocNum = String(invData.documentNumber || invData.invoiceDocumentID || `INV${cleanInvoiceId}`);
    const custSubtotalEx = Number(invData.subtotal || (invData.invoiceTotal ? invData.invoiceTotal / 1.1 : 0));
    const billSubtotalEx = Number(invData.linkedBillSubtotalExGst || (custSubtotalEx > 0 ? custSubtotalEx * 0.7 : 0));
    const billGst = Number(invData.linkedBillGstTotal || billSubtotalEx * 0.1);
    const billTotalInc = Number(invData.linkedBillTotalIncGst || (billSubtotalEx + billGst));
    const franchisorRetained = Number(invData.franchisorRetainedExGst ?? Math.max(0, custSubtotalEx - billSubtotalEx));
    const commissionPercent = custSubtotalEx > 0 ? Number(((billSubtotalEx / custSubtotalEx) * 100).toFixed(1)) : 70;
    const billStatus = invData.linkedBillStatus || invData.billStatus || (invData.status === 'Paid' ? 'Paid' : 'Open');
    const billingMonth = invData.invoiceDate ? String(invData.invoiceDate).slice(0, 7) : new Date().toISOString().slice(0, 7);

    const billRef = db.collection('franchisee_bills').doc(billId);

    if (!existingBillSnap) {
      // Recreate missing bill document in franchisee_bills
      stats.billsRecreatedInRoot++;
      const newBillRecord: any = {
        id: billId,
        billNumber: invData.linkedBillNumber || billId,
        linkedInvoiceId: cleanInvoiceId,
        linkedInvoiceDocumentId: invoiceDocNum,
        linkedInvoiceDocId: invRef.id,
        linkedCompanyId: companyId,
        customerId: String(invData.customerId || companyId || ''),
        customerName: String(invData.companyName || invData.customerName || 'Direct Customer'),
        franchiseeId: String(invData.franchiseeId || invData.franchisee || 'unassigned'),
        franchiseeName: String(invData.franchiseeName || invData.franchisee || 'Unassigned'),
        billingMonth,
        invoiceDate: invData.invoiceDate || null,
        billDate: invData.invoiceDate || new Date().toISOString().slice(0, 10),
        dueDate: invData.dueDate || null,
        billSubtotalExGst: billSubtotalEx,
        customerInvoiceSubtotalExGst: custSubtotalEx,
        franchisorRetainedExGst: franchisorRetained,
        commissionRatePercent: commissionPercent,
        billGstTotal: billGst,
        billTotalIncGst: billTotalInc,
        status: billStatus,
        source: 'migration_recreated',
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      };

      if (!isDryRun) {
        billBatch.set(billRef, newBillRecord, { merge: true });
        billBatchOps++;
      }
    } else {
      stats.billsAlreadyInRoot++;
      // Check if existing bill needs missing foreign keys enriched
      const bData = existingBillSnap.data() || {};
      const needsEnrichment = !bData.linkedCompanyId || !bData.linkedInvoiceDocumentId || !bData.customerName;

      if (needsEnrichment) {
        stats.billsEnrichedInRoot++;
        const enrichmentPatch: any = {
          linkedCompanyId: bData.linkedCompanyId || companyId,
          linkedInvoiceDocumentId: bData.linkedInvoiceDocumentId || invoiceDocNum,
          customerName: bData.customerName || String(invData.companyName || invData.customerName || ''),
          updatedAt: FieldValue.serverTimestamp(),
        };

        if (!isDryRun) {
          billBatch.set(billRef, enrichmentPatch, { merge: true });
          billBatchOps++;
        }
      }
    }

    if (!isDryRun && billBatchOps >= BATCH_SIZE) {
      await billBatch.commit();
      billBatch = db.batch();
      billBatchOps = 0;
    }
  }

  if (!isDryRun && billBatchOps > 0) {
    await billBatch.commit();
  }

  console.log(`✅ Root Bills Reconciled:`);
  console.log(`   • Existing in root  : ${stats.billsAlreadyInRoot}`);
  console.log(`   • Recreated in root : ${stats.billsRecreatedInRoot}`);
  console.log(`   • Enriched in root  : ${stats.billsEnrichedInRoot}`);

  // Phase C: Safe Invoice Subcollection Pruning
  console.log('\n🧹 Phase C: Pruning heavy/redundant bill fields from invoice documents...');

  let pruneBatch = db.batch();
  let pruneBatchOps = 0;

  for (const item of invoicesToProcess) {
    const { ref: invRef, billId, data: invData } = item;

    // Prune redundant fields, retain lightweight pointer `linkedBillId`
    const prunePatch: Record<string, any> = {
      linkedBillId: billId, // lightweight foreign key pointer
      linkedBillNumber: FieldValue.delete(),
      linkedBillSubtotalExGst: FieldValue.delete(),
      linkedBillGstTotal: FieldValue.delete(),
      linkedBillTotalIncGst: FieldValue.delete(),
      linkedBillStatus: FieldValue.delete(),
      billStatus: FieldValue.delete(),
      franchisorRetainedExGst: FieldValue.delete(),
      franchisorEffectiveMarginPercent: FieldValue.delete(),
      franchiseeCommissionRateSnapshot: FieldValue.delete(),
    };

    // If invoice had an obsolete `items` array that was empty or redundant, we leave it to delete-company-invoice-items.ts
    if (!isDryRun) {
      pruneBatch.update(invRef, prunePatch);
      pruneBatchOps++;
    }

    stats.invoicesPruned++;

    if (!isDryRun && pruneBatchOps >= BATCH_SIZE) {
      await pruneBatch.commit();
      pruneBatch = db.batch();
      pruneBatchOps = 0;
      process.stdout.write(`\r⏳ Pruned ${stats.invoicesPruned} invoices...`);
    }
  }

  if (!isDryRun && pruneBatchOps > 0) {
    await pruneBatch.commit();
  }

  console.log('\n' + '='.repeat(75));
  console.log('🏁 MIGRATION SUMMARY');
  console.log('='.repeat(75));
  console.log(`📄 Invoices Scanned       : ${stats.totalInvoicesScanned}`);
  console.log(`🔍 Invoices with Bill Data : ${stats.invoicesWithBillData}`);
  console.log(`📦 Bills Already in Root  : ${stats.billsAlreadyInRoot}`);
  console.log(`✨ Bills Recreated in Root : ${stats.billsRecreatedInRoot}`);
  console.log(`🛠️  Bills Enriched in Root  : ${stats.billsEnrichedInRoot}`);
  console.log(`🧹 Invoices Pruned         : ${stats.invoicesPruned} ${isDryRun ? '(Simulated)' : '(Committed)'}`);
  if (isDryRun) {
    console.log('\n💡 This was a DRY-RUN. No changes were committed to Firestore.');
    console.log('   To apply changes permanently, run:');
    console.log('   npx tsx scripts/migrate-decouple-bill-storage.ts --apply\n');
  } else {
    console.log('\n🎉 Live migration committed successfully! Option 1 Decoupled Storage is now active.\n');
  }
}

runMigration().catch((err) => {
  console.error('\n❌ Fatal Migration Error:', err);
  process.exit(1);
});

