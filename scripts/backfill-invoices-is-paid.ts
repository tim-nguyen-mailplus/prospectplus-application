import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);
const BATCH_SIZE = 400;

const isDryRun = process.argv.includes('--dry-run');

function isTargetStatus(statusVal: any): boolean {
  if (!statusVal) return false;
  const s = String(statusVal).trim().toLowerCase();
  return (
    s === 'paid in full' ||
    s === 'paid in full.' ||
    s === 'paid_in_full' ||
    s === 'voided' ||
    s === 'void'
  );
}

function matchesTarget(data: any): boolean {
  return isTargetStatus(data.status) || isTargetStatus(data.invoiceStatus);
}

async function backfillInvoices() {
  console.log(`=======================================================`);
  console.log(`Starting isPaid Backfill Script`);
  console.log(`Target statuses: "Paid in Full", "Voided" (case-insensitive)`);
  console.log(`Mode: ${isDryRun ? 'DRY RUN (no database writes)' : 'EXECUTE (updating Firestore)'}`);
  console.log(`=======================================================\n`);

  let totalScanned = 0;
  let totalMatched = 0;
  let alreadyPaidCount = 0;
  let toUpdateCount = 0;
  let updatedCount = 0;

  let batch = db.batch();
  let batchCount = 0;

  // 1. Process collectionGroup('invoices')
  console.log('Streaming collectionGroup("invoices")...');
  const stream = db.collectionGroup('invoices').stream();

  for await (const chunk of stream) {
    const doc = chunk as unknown as FirebaseFirestore.QueryDocumentSnapshot;
    totalScanned++;
    const data = doc.data() || {};

    if (totalScanned % 1000 === 0) {
      console.log(`  Scanned ${totalScanned} invoices so far (Matched: ${totalMatched}, Needs Update: ${toUpdateCount})...`);
    }

    if (matchesTarget(data)) {
      totalMatched++;
      if (data.isPaid === true) {
        alreadyPaidCount++;
      } else {
        toUpdateCount++;
        if (!isDryRun) {
          batch.set(
            doc.ref,
            {
              isPaid: true,
              isPaidUpdatedBy: 'backfill_script',
              isPaidUpdatedAt: new Date().toISOString(),
            },
            { merge: true }
          );
          batchCount++;
          updatedCount++;

          if (batchCount >= BATCH_SIZE) {
            try {
              await batch.commit();
            } catch (batchErr) {
              console.warn(`  Batch commit error, retrying once in 1s...`, batchErr);
              await new Promise((r) => setTimeout(r, 1000));
              await batch.commit();
            }
            console.log(`  Committed batch: ${updatedCount} docs updated so far.`);
            batch = db.batch();
            batchCount = 0;
          }
        }
      }
    }
  }

  // 2. Process top-level 'invoices' collection if any exists
  try {
    const topLevelSnap = await db.collection('invoices').limit(500).get();
    if (!topLevelSnap.empty) {
      console.log(`\nChecking top-level 'invoices' collection (${topLevelSnap.size} docs)...`);
      for (const doc of topLevelSnap.docs) {
        totalScanned++;
        const data = doc.data() || {};
        if (matchesTarget(data)) {
          totalMatched++;
          if (data.isPaid === true) {
            alreadyPaidCount++;
          } else {
            toUpdateCount++;
            if (!isDryRun) {
              batch.set(
                doc.ref,
                {
                  isPaid: true,
                  isPaidUpdatedBy: 'backfill_script',
                  isPaidUpdatedAt: new Date().toISOString(),
                },
                { merge: true }
              );
              batchCount++;
              updatedCount++;
            }
          }
        }
      }
    }
  } catch (e: any) {
    // top-level may not exist
  }

  // Final commit for any remaining documents in batch
  if (!isDryRun && batchCount > 0) {
    await batch.commit();
    console.log(`  Committed final batch: ${updatedCount} docs updated in total.`);
  }

  console.log(`\n=======================================================`);
  console.log(`Backfill Summary:`);
  console.log(`  Total Invoices Scanned:     ${totalScanned}`);
  console.log(`  Target Matches Found:       ${totalMatched}`);
  console.log(`  Already Had isPaid=true:    ${alreadyPaidCount}`);
  console.log(`  Required isPaid=true:       ${toUpdateCount}`);
  if (!isDryRun) {
    console.log(`  Successfully Updated:       ${updatedCount}`);
  } else {
    console.log(`  [DRY RUN] Run without --dry-run to commit updates.`);
  }
  console.log(`=======================================================`);
}

backfillInvoices()
  .then(() => {
    console.log('Script execution finished.');
    process.exit(0);
  })
  .catch((err) => {
    console.error('Script encountered error:', err);
    process.exit(1);
  });
