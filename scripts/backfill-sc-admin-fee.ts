import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

function isScPrefix(name: unknown): boolean {
  if (typeof name !== 'string') return false;
  return name.trim().toUpperCase().startsWith('SC -');
}

async function processCollection(collectionName: 'companies' | 'leads', dryRun: boolean) {
  const snap = await db.collection(collectionName).get();
  let matched = 0;
  let alreadyYes = 0;
  let needsUpdate = 0;

  const docsToUpdate: Array<{ id: string; name: string; current: unknown }> = [];

  for (const doc of snap.docs) {
    const data = doc.data();
    const companyName = data.companyName ?? data.name ?? '';
    if (!isScPrefix(companyName)) continue;

    matched++;
    const current = data.accountAdminFeeNotApplicable;
    if (String(current ?? '').trim().toLowerCase() === 'yes') {
      alreadyYes++;
      continue;
    }

    needsUpdate++;
    docsToUpdate.push({
      id: doc.id,
      name: String(companyName),
      current: current ?? null,
    });
  }

  console.log(`\n[${collectionName}] Total scanned: ${snap.size}`);
  console.log(`[${collectionName}] Matched "SC -": ${matched}`);
  console.log(`[${collectionName}] Already "Yes": ${alreadyYes}`);
  console.log(`[${collectionName}] Needs update to "Yes": ${needsUpdate}`);

  if (docsToUpdate.length > 0) {
    console.log(`[${collectionName}] Sample / List of records to update:`);
    for (const item of docsToUpdate.slice(0, 30)) {
      console.log(`  - ${item.id}: "${item.name}" (current: ${JSON.stringify(item.current)})`);
    }
    if (docsToUpdate.length > 30) {
      console.log(`  ... and ${docsToUpdate.length - 30} more`);
    }
  }

  if (!dryRun && docsToUpdate.length > 0) {
    const nowIso = new Date().toISOString();
    const BATCH_SIZE = 400;
    let updated = 0;

    for (let i = 0; i < docsToUpdate.length; i += BATCH_SIZE) {
      const chunk = docsToUpdate.slice(i, i + BATCH_SIZE);
      const batch = db.batch();
      for (const item of chunk) {
        const ref = db.collection(collectionName).doc(item.id);
        batch.update(ref, {
          accountAdminFeeNotApplicable: 'Yes',
          updatedAt: nowIso,
        });
      }
      await batch.commit();
      updated += chunk.length;
      console.log(`[${collectionName}] Committed batch: ${updated}/${docsToUpdate.length}`);
    }
  }

  return { matched, alreadyYes, needsUpdate, docsToUpdate };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log(`=== Backfill SC - accountAdminFeeNotApplicable = "Yes" (${dryRun ? 'DRY RUN' : 'LIVE'}) ===`);

  await processCollection('companies', dryRun);
  await processCollection('leads', dryRun);

  console.log('\nDone.');
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
