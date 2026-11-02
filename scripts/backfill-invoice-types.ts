import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);
const BATCH_SIZE = 400;

function shouldNormalizeToService(val: any): boolean {
  const s = String(val || '').trim().toLowerCase();
  return s === 'serivce invoice' || s === 'service invoice' || s === 'serivce';
}

async function backfillSubcollectionGroup(groupName: string) {
  console.log(`Scanning collectionGroup("${groupName}") for "Serivce Invoice" / "Service Invoice"...`);
  const stream = db.collectionGroup(groupName).stream();

  let batch = db.batch();
  let batchCount = 0;
  let updatedCount = 0;
  let totalScanned = 0;

  for await (const chunk of stream) {
    const doc = chunk as unknown as FirebaseFirestore.QueryDocumentSnapshot;
    totalScanned++;
    const data = doc.data() || {};
    const updates: Record<string, any> = {};

    if (shouldNormalizeToService(data.invoiceType)) {
      updates.invoiceType = 'Service';
    }
    if (shouldNormalizeToService(data.type)) {
      updates.type = 'Service';
    }
    if (shouldNormalizeToService(data.invoice_type)) {
      updates.invoice_type = 'Service';
    }

    if (Object.keys(updates).length > 0) {
      batch.update(doc.ref, updates);
      batchCount++;
      updatedCount++;

      if (batchCount >= BATCH_SIZE) {
        await batch.commit();
        console.log(`  [${groupName}] Committed batch (${updatedCount} updated so far)...`);
        batch = db.batch();
        batchCount = 0;
      }
    }
  }

  if (batchCount > 0) {
    await batch.commit();
  }

  console.log(`Done with "${groupName}"! Scanned ${totalScanned} docs, updated ${updatedCount} docs to invoiceType: "Service".`);
}

async function main() {
  await backfillSubcollectionGroup('invoices');
  await backfillSubcollectionGroup('invoice_templates');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Migration error:', err);
    process.exit(1);
  });
