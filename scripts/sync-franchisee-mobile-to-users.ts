/**
 * One-off migration script:
 * Syncs the 'mobile' field from documents in the 'franchisees' collection
 * to the 'mobileNumber' field of their linked user documents in the 'users' collection.
 * 
 * Usage:
 *   npx tsx scripts/sync-franchisee-mobile-to-users.ts --dry-run
 *   npx tsx scripts/sync-franchisee-mobile-to-users.ts
 *   npx tsx scripts/sync-franchisee-mobile-to-users.ts --overwrite
 */

import { adminApp } from '../src/lib/firebase-admin';
import { normalizeAustralianMobile } from '../src/lib/phone-utils';

interface SyncStats {
  totalFranchisees: number;
  franchiseesWithMobile: number;
  franchiseesWithoutMobile: number;
  franchiseesWithNoLinkedUsers: number;
  totalLinkedUsersFound: number;
  usersUpdated: number;
  usersSkippedAlreadyHasMobile: number;
  usersSkippedNoMobileOnFranchisee: number;
  errors: number;
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const overwriteExisting = args.includes('--overwrite');

  console.log('\n================================================================');
  console.log('🔄 Franchisee -> User Mobile Number Sync Script');
  console.log('================================================================');
  console.log(`Mode:            ${isDryRun ? '🔍 DRY RUN (No changes will be written)' : '⚡ LIVE RUN (Firestore will be updated)'}`);
  console.log(`Overwrite Mode:  ${overwriteExisting ? '⚠️  ENABLED (Will overwrite existing mobileNumber)' : '🛡️  DISABLED (Only fills missing/empty mobileNumber)'}`);
  console.log('----------------------------------------------------------------\n');

  const db = adminApp.firestore();

  // 1. Fetch all franchisees and all users
  console.log('📦 Fetching franchisees and users collections from Firestore...');
  const [franchiseesSnap, usersSnap] = await Promise.all([
    db.collection('franchisees').get(),
    db.collection('users').get()
  ]);

  console.log(`✅ Loaded ${franchiseesSnap.size} franchisee records and ${usersSnap.size} user records.\n`);

  // Build lookup map for users
  const userMap = new Map<string, { id: string; ref: FirebaseFirestore.DocumentReference; data: FirebaseFirestore.DocumentData }>();
  usersSnap.forEach((doc) => {
    userMap.set(doc.id, {
      id: doc.id,
      ref: doc.ref,
      data: doc.data()
    });
  });

  const stats: SyncStats = {
    totalFranchisees: franchiseesSnap.size,
    franchiseesWithMobile: 0,
    franchiseesWithoutMobile: 0,
    franchiseesWithNoLinkedUsers: 0,
    totalLinkedUsersFound: 0,
    usersUpdated: 0,
    usersSkippedAlreadyHasMobile: 0,
    usersSkippedNoMobileOnFranchisee: 0,
    errors: 0
  };

  // Track planned updates: userId -> { userRef, email, currentMobile, newMobile, franchiseeId, franchiseeName }
  const plannedUpdates = new Map<string, {
    userRef: FirebaseFirestore.DocumentReference;
    email: string;
    currentMobile: string;
    newMobile: string;
    franchiseeId: string;
    franchiseeName: string;
  }>();

  for (const fDoc of franchiseesSnap.docs) {
    const fId = fDoc.id;
    const fData = fDoc.data() || {};
    const fName = fData.name || fData.franchiseeName || fId;
    const rawMobile = (fData.mobile ?? '').toString().trim();

    if (!rawMobile) {
      stats.franchiseesWithoutMobile++;
      continue;
    }
    stats.franchiseesWithMobile++;

    // Format / normalize mobile number (prefer Australian 10-digit format 04XXXXXXXX, fallback to cleaned raw)
    const normalizedMobile = normalizeAustralianMobile(rawMobile) || rawMobile;

    // Determine linked user UIDs
    const linkedUids = new Set<string>();

    // 1. Explicit linkedUserIds array
    if (Array.isArray(fData.linkedUserIds)) {
      fData.linkedUserIds.forEach((uid: any) => {
        if (uid && typeof uid === 'string') linkedUids.add(uid.trim());
      });
    }

    // 2. Explicit currentOwnerUserId
    if (fData.currentOwnerUserId && typeof fData.currentOwnerUserId === 'string') {
      linkedUids.add(fData.currentOwnerUserId.trim());
    }

    // 3. Fallback: if no explicit linked users on franchisee doc, check user docs matching this franchisee
    if (linkedUids.size === 0) {
      for (const [uId, uRecord] of userMap.entries()) {
        const uData = uRecord.data;
        const matchesFranchiseeId = String(uData.franchiseeId ?? '') === fId || String(uData.franchiseeInternalId ?? '') === fId;
        const matchesArray = Array.isArray(uData.linkedFranchiseeIds) && uData.linkedFranchiseeIds.map(String).includes(fId);
        const matchesEmail = fData.email && uData.email && String(fData.email).trim().toLowerCase() === String(uData.email).trim().toLowerCase();

        if (matchesFranchiseeId || matchesArray || matchesEmail) {
          linkedUids.add(uId);
        }
      }
    }

    if (linkedUids.size === 0) {
      stats.franchiseesWithNoLinkedUsers++;
      console.log(`⚠️  [No linked user] Franchisee ${fId} (${fName}) has mobile '${rawMobile}' but no associated user was found.`);
      continue;
    }

    // Evaluate each linked user
    for (const uid of linkedUids) {
      const uRecord = userMap.get(uid);
      if (!uRecord) {
        console.warn(`⚠️  [User not found] Franchisee ${fId} references user UID '${uid}', but no document exists in 'users' collection.`);
        continue;
      }

      stats.totalLinkedUsersFound++;
      const uData = uRecord.data;
      const currentMobile = (uData.mobileNumber ?? '').toString().trim();
      const userEmail = uData.email || 'No email';

      const needsUpdate = !currentMobile || overwriteExisting;

      if (!needsUpdate) {
        stats.usersSkippedAlreadyHasMobile++;
        // If current mobile is already identical, it's consistent
        if (currentMobile === normalizedMobile) {
          // already matching
        } else {
          console.log(`ℹ️  [Skipped - Already has mobile] User ${uid} (${userEmail}) already has mobile '${currentMobile}'. Franchisee mobile is '${normalizedMobile}'. Use --overwrite to replace.`);
        }
        continue;
      }

      // Check if already queued by another franchise (in case user is multi-unit owner)
      if (plannedUpdates.has(uid)) {
        const existing = plannedUpdates.get(uid)!;
        if (existing.newMobile !== normalizedMobile) {
          console.warn(`⚠️  [Conflict] User ${uid} linked to multiple franchises (${existing.franchiseeName} vs ${fName}). Retaining mobile from ${existing.franchiseeName}.`);
        }
        continue;
      }

      plannedUpdates.set(uid, {
        userRef: uRecord.ref,
        email: userEmail,
        currentMobile,
        newMobile: normalizedMobile,
        franchiseeId: fId,
        franchiseeName: fName
      });

      console.log(`✨ [Queue update] User: ${userEmail} (${uid}) | Franchise: ${fId} (${fName}) | ${currentMobile ? `'${currentMobile}' -> ` : 'None -> '}'${normalizedMobile}'`);
    }
  }

  stats.usersUpdated = plannedUpdates.size;

  console.log('\n----------------------------------------------------------------');
  console.log(`📊 Planned Updates Summary: ${plannedUpdates.size} user(s) to update`);
  console.log('----------------------------------------------------------------');

  if (plannedUpdates.size === 0) {
    console.log('✅ No user records require updating.');
    printStats(stats, isDryRun);
    process.exit(0);
  }

  // If dry-run, stop here
  if (isDryRun) {
    console.log('\n🔍 DRY RUN COMPLETE: No modifications were saved to Firestore.');
    console.log('To apply these changes, re-run without the --dry-run flag:');
    console.log('  npx tsx scripts/sync-franchisee-mobile-to-users.ts\n');
    printStats(stats, isDryRun);
    process.exit(0);
  }

  // 2. Perform Batch Writes to Firestore
  console.log(`\n💾 Writing updates in batches to Firestore (batch limit: 400)...`);
  const nowStr = new Date().toISOString();
  const updatesArray = Array.from(plannedUpdates.entries());
  const BATCH_SIZE = 400;

  for (let i = 0; i < updatesArray.length; i += BATCH_SIZE) {
    const chunk = updatesArray.slice(i, i + BATCH_SIZE);
    const batch = db.batch();

    for (const [uid, item] of chunk) {
      batch.update(item.userRef, {
        mobileNumber: item.newMobile,
        // Also sync phoneNumber if missing for legacy services
        ...(item.currentMobile ? {} : { phoneNumber: item.newMobile }),
        updatedAt: nowStr,
        lastMobileSyncFromFranchiseeAt: nowStr
      });
    }

    try {
      await batch.commit();
      console.log(`✅ Committed batch ${Math.floor(i / BATCH_SIZE) + 1} (${chunk.length} users updated)`);
    } catch (err: any) {
      stats.errors += chunk.length;
      console.error(`❌ Error committing batch:`, err);
    }
  }

  console.log('\n🎉 Live sync completed!');
  printStats(stats, isDryRun);
  process.exit(stats.errors > 0 ? 1 : 0);
}

function printStats(stats: SyncStats, isDryRun: boolean) {
  console.log('================================================================');
  console.log('📈 Final Statistics');
  console.log('================================================================');
  console.log(`Total Franchisees:                   ${stats.totalFranchisees}`);
  console.log(`Franchisees with mobile:             ${stats.franchiseesWithMobile}`);
  console.log(`Franchisees without mobile:          ${stats.franchiseesWithoutMobile}`);
  console.log(`Franchisees with no linked users:    ${stats.franchiseesWithNoLinkedUsers}`);
  console.log(`Total Linked Users Checked:          ${stats.totalLinkedUsersFound}`);
  console.log(`Users ${isDryRun ? 'To Update (Dry Run)' : 'Updated Successfully'}:      ${stats.usersUpdated}`);
  console.log(`Users Skipped (Already have mobile): ${stats.usersSkippedAlreadyHasMobile}`);
  console.log(`Errors:                              ${stats.errors}`);
  console.log('================================================================\n');
}

main().catch((err) => {
  console.error('❌ Fatal error in sync script:', err);
  process.exit(1);
});
