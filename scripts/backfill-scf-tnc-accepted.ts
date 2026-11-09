import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);
const BATCH_SIZE = 400;

function isScfDocAccepted(data: Record<string, any>): boolean {
  const status = String(data.status || '').trim();
  return (
    status === 'Accepted' ||
    status === 'Signed' ||
    status === 'Quote Accepted' ||
    Boolean(data.acceptedAt) ||
    Boolean(data.signedAt)
  );
}

function getScfDocAcceptedAt(data: Record<string, any>): string | null {
  return (
    data.acceptedAt ||
    data.signedAt ||
    data.termsAcceptedAt ||
    data.updatedAt ||
    data.createdAt ||
    null
  );
}

async function main() {
  console.log('Starting backfill of T&C acceptance from accepted SCFs...');

  // 1. Scan all `scfs` subcollection docs via collectionGroup
  console.log('Scanning collectionGroup("scfs")...');
  const scfStream = db.collectionGroup('scfs').stream();
  const parentAcceptedMap = new Map<string, string>(); // key: `${col}/${docId}`, value: acceptedAt ISO string

  let scfBatch = db.batch();
  let scfBatchCount = 0;
  let scfDocsUpdated = 0;
  let scfDocsScanned = 0;

  for await (const chunk of scfStream) {
    const scfDoc = chunk as unknown as FirebaseFirestore.QueryDocumentSnapshot;
    scfDocsScanned++;
    const data = scfDoc.data() || {};

    if (isScfDocAccepted(data)) {
      const acceptedAt = getScfDocAcceptedAt(data) || new Date().toISOString();
      const parentDocRef = scfDoc.ref.parent.parent;
      if (parentDocRef) {
        const key = `${parentDocRef.parent.id}/${parentDocRef.id}`;
        const existing = parentAcceptedMap.get(key);
        if (!existing || acceptedAt > existing) {
          parentAcceptedMap.set(key, acceptedAt);
        }
      }

      if (!data.termsAccepted || !data.termsAcceptedAt) {
        scfBatch.update(scfDoc.ref, {
          termsAccepted: true,
          termsAcceptedAt: data.termsAcceptedAt || acceptedAt,
        });
        scfBatchCount++;
        scfDocsUpdated++;

        if (scfBatchCount >= BATCH_SIZE) {
          await scfBatch.commit();
          scfBatch = db.batch();
          scfBatchCount = 0;
        }
      }
    }
  }

  if (scfBatchCount > 0) {
    await scfBatch.commit();
  }
  console.log(
    `Scanned ${scfDocsScanned} SCF subcollection docs (${parentAcceptedMap.size} parents with accepted SCFs, updated ${scfDocsUpdated} SCF docs).`
  );

  // 2. Scan `leads` and `companies` collections
  for (const colName of ['leads', 'companies'] as const) {
    console.log(`Scanning "${colName}" collection...`);
    const stream = db.collection(colName).stream();

    let batch = db.batch();
    let batchCount = 0;
    let updatedCount = 0;
    let totalScanned = 0;

    for await (const chunk of stream) {
      const docSnap = chunk as unknown as FirebaseFirestore.QueryDocumentSnapshot;
      totalScanned++;
      const data = docSnap.data() || {};
      const key = `${colName}/${docSnap.id}`;

      const subcollectionAcceptedAt = parentAcceptedMap.get(key) || null;
      const altKey = `${colName === 'leads' ? 'companies' : 'leads'}/${docSnap.id}`;
      const altSubcollectionAcceptedAt = parentAcceptedMap.get(altKey) || null;

      let scfLinkAcceptedAt: string | null = null;
      if (Array.isArray(data.scfLinks)) {
        const acceptedLink = data.scfLinks.find((s: any) => isScfDocAccepted(s || {}));
        if (acceptedLink) {
          scfLinkAcceptedAt = getScfDocAcceptedAt(acceptedLink) || null;
        }
      }

      const hasAcceptedScf = Boolean(
        data.scfAcceptedAt ||
          data.manualScfAcceptedDate ||
          data.scfStatus === 'Accepted' ||
          data.scfStatus === 'Signed' ||
          subcollectionAcceptedAt ||
          altSubcollectionAcceptedAt ||
          scfLinkAcceptedAt ||
          (Array.isArray(data.scfLinks) && data.scfLinks.some((s: any) => isScfDocAccepted(s || {})))
      );

      if (!hasAcceptedScf) continue;

      const resolvedAcceptedAt =
        data.scfAcceptedAt ||
        data.manualScfAcceptedDate ||
        subcollectionAcceptedAt ||
        altSubcollectionAcceptedAt ||
        scfLinkAcceptedAt ||
        data.tncAcceptedAt ||
        data.termsAcceptedAt ||
        data.emailTermsAcceptedAt ||
        data.signedUpAt ||
        data.updatedAt ||
        new Date().toISOString();

      const updates: Record<string, any> = {};

      if (!data.scfAcceptedAt) {
        updates.scfAcceptedAt = resolvedAcceptedAt;
      }
      if (!data.tncAcceptedAt) {
        updates.tncAcceptedAt = resolvedAcceptedAt;
      }
      if (!data.termsAccepted) {
        updates.termsAccepted = true;
      }
      if (!data.termsAcceptedAt) {
        updates.termsAcceptedAt = resolvedAcceptedAt;
      }
      if (!data.emailTermsAcceptedAt) {
        updates.emailTermsAcceptedAt = resolvedAcceptedAt;
      }

      if (Object.keys(updates).length > 0) {
        batch.update(docSnap.ref, updates);
        batchCount++;
        updatedCount++;

        if (batchCount >= BATCH_SIZE) {
          await batch.commit();
          console.log(`  [${colName}] Committed batch (${updatedCount} updated so far)...`);
          batch = db.batch();
          batchCount = 0;
        }
      }
    }

    if (batchCount > 0) {
      await batch.commit();
    }

    console.log(`Done with "${colName}"! Scanned ${totalScanned} docs, backfilled ${updatedCount} docs.`);
  }

  console.log('Backfill complete!');
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Backfill failed:', err);
    process.exit(1);
  });

