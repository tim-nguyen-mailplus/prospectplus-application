import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  calculateDailyPartnerSweeps,
  classifyPartnerLodgementPackage,
  type PartnerLocationEntry,
  type PartnerPackageInput,
} from '@/lib/partner-lodgement-scans';

/**
 * One-off historical backfill for Partner Location daily sweep times,
 * Late Lodgement flags, and Missed Sweep indicators.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/backfill-partner-sweeps.ts --dry-run
 *   npx tsx --env-file=.env.local scripts/backfill-partner-sweeps.ts --from 2026-11-01 --write
 */
async function main() {
  const args = process.argv.slice(2);
  const shouldWrite = args.includes('--write');
  const fromArgIndex = args.indexOf('--from');
  const fromDateStr =
    fromArgIndex !== -1 && args[fromArgIndex + 1]
      ? args[fromArgIndex + 1]
      : new Date(Date.now() - 60 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

  const fromIso = new Date(`${fromDateStr}T00:00:00.000Z`).toISOString();
  const db = getFirestore(adminApp);

  console.log(`Mode: ${shouldWrite ? 'WRITE' : 'DRY-RUN'} | From: ${fromIso}`);

  // 1. Load partner locations
  const partnerLocationMap: Record<string, PartnerLocationEntry> = {};
  const pLocSnap = await db.collection('partner_locations').get();
  pLocSnap.docs.forEach((doc) => {
    const data = doc.data();
    const key = String(data.internalId || doc.id || '');
    if (key) {
      partnerLocationMap[key] = { id: doc.id, name: data.name || 'Unknown Location' };
    }
  });

  // 2. Load packages in window
  const pkgSnap = await db
    .collection('packages')
    .where('latest_scan_at', '>=', fromIso)
    .select(
      'code',
      'sync_date',
      'latest_scan_at',
      'scans',
      'real_time_status',
      'ghost_parcel'
    )
    .get();

  const classified = pkgSnap.docs
    .map((doc) => {
      const pkg = { ...(doc.data() as PartnerPackageInput), code: doc.data().code || doc.id };
      const classification = classifyPartnerLodgementPackage(pkg, partnerLocationMap);
      return { docId: doc.id, pkg, classification };
    })
    .filter((item) => item.classification.isPartnerLodged && !item.classification.isFutile);

  const { dailySummariesByKey, itemEvaluationsByCode } = calculateDailyPartnerSweeps(classified);

  let missedSweepDays = 0;
  let lateLodgements = 0;
  dailySummariesByKey.forEach((s) => {
    if (s.isMissedSweep) missedSweepDays++;
    lateLodgements += s.lateLodgementCount;
  });

  console.log(
    JSON.stringify(
      {
        totalPackagesScanned: pkgSnap.size,
        partnerLodgedPackages: classified.length,
        locationDayBuckets: dailySummariesByKey.size,
        missedSweepDays,
        lateLodgements,
      },
      null,
      2
    )
  );

  if (!shouldWrite) {
    console.log('Dry run complete. Re-run with --write to persist to Firestore.');
    return;
  }

  const evaluatedAt = new Date().toISOString();
  const BATCH_LIMIT = 400;
  let batch = db.batch();
  let opCount = 0;

  const commitIfNeeded = async (force = false) => {
    if (opCount >= BATCH_LIMIT || (force && opCount > 0)) {
      await batch.commit();
      batch = db.batch();
      opCount = 0;
    }
  };

  for (const summary of dailySummariesByKey.values()) {
    const docId = `${summary.partnerLocationId}_${summary.dayKey}`.replace(/[/\\]/g, '_');
    const ref = db.collection('partner_location_daily_sweeps').doc(docId);
    batch.set(ref, { ...summary, calculatedAt: evaluatedAt }, { merge: true });
    opCount++;
    await commitIfNeeded();
  }

  for (const item of classified) {
    const evalData = itemEvaluationsByCode.get(item.pkg.code);
    if (!evalData) continue;
    const ref = db.collection('packages').doc(item.docId);
    batch.set(
      ref,
      {
        sweep_evaluation: {
          ...evalData,
          partnerLocationId: item.classification.partnerLocationId,
          evaluatedAt,
        },
      },
      { merge: true }
    );
    opCount++;
    await commitIfNeeded();
  }

  await commitIfNeeded(true);
  console.log('Backfill committed successfully.');
}

main().catch((err) => {
  console.error('Backfill failed:', err);
  process.exit(1);
});
