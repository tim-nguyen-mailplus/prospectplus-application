import { adminApp } from '../src/lib/firebase-admin';
import {
  canAssignToAm,
  getAestDateString,
  getUserDisplayName,
  resolveAmWithBackup,
  selectAmWithOptionA,
  type AmCandidate,
} from '../src/lib/leave-utils';
import type { UserProfile } from '../src/lib/types';

const db = adminApp.firestore();

function parseArgs(argv: string[]) {
  const dryRun = argv.includes('--dry-run');
  const all = argv.includes('--all');
  const sinceArg = argv.find((a) => a.startsWith('--since='));
  const daysArg = argv.find((a) => a.startsWith('--days='));

  let cutoffDate: Date | null = null;
  if (!all) {
    if (sinceArg) {
      const val = sinceArg.split('=')[1];
      const parsed = new Date(`${val}T00:00:00+11:00`);
      if (!Number.isNaN(parsed.getTime())) {
        cutoffDate = parsed;
      }
    } else {
      const days = daysArg ? Math.max(1, parseInt(daysArg.split('=')[1], 10) || 1) : 1;
      cutoffDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    }
  }

  return { dryRun, all, cutoffDate };
}

function getLeadCreatedDate(data: Record<string, any>): Date | null {
  if (data.createdAt && typeof data.createdAt.toDate === 'function') {
    return data.createdAt.toDate();
  }
  if (typeof data.dateLeadEntered === 'string') {
    const d = new Date(data.dateLeadEntered);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return null;
}

async function main() {
  const { dryRun, all, cutoffDate } = parseArgs(process.argv.slice(2));
  const todayAest = getAestDateString();

  console.log('--- Reassign On-Leave AM Leads ---');
  console.log(`Date (Australia/Sydney): ${todayAest}`);
  console.log(`Mode: ${dryRun ? 'DRY RUN (no writes)' : 'LIVE (updating Firestore)'}`);
  console.log(
    all
      ? 'Scope: ALL active leads'
      : `Scope: Leads created since ${cutoffDate?.toISOString()}`
  );

  // 1. Load all Account Managers
  const usersSnap = await db
    .collection('users')
    .where('assignedRoles', 'array-contains-any', ['Account Manager', 'Account Managers'])
    .get();

  const allAms: AmCandidate[] = usersSnap.docs.map((doc) => ({
    id: doc.id,
    data: doc.data() as UserProfile,
  }));
  const poolAms = allAms.filter(
    (u) => Array.isArray(u.data.assignedRoles) && u.data.assignedRoles.includes('Account Manager')
  );

  const onLeaveBlocked = allAms.filter((u) => !canAssignToAm(u.data));
  if (onLeaveBlocked.length === 0) {
    console.log('No Account Managers are currently actively on leave with Stop Assignments enabled. Exiting.');
    return;
  }

  console.log(
    'Currently blocked AMs:',
    onLeaveBlocked
      .map((u) => `${getUserDisplayName(u.data)} (Backup: ${u.data.leaveProfile?.backupAmName || 'None'})`)
      .join(', ')
  );

  // Build quick lookup by lowercase name and UID
  const blockedByKey = new Map<string, AmCandidate>();
  for (const am of onLeaveBlocked) {
    const name = getUserDisplayName(am.data);
    if (name) blockedByKey.set(name.toLowerCase(), am);
    blockedByKey.set(am.id.toLowerCase(), am);
  }

  // 2. Scan leads
  const leadsSnap = await db.collection('leads').get();
  let scanned = 0;
  let reassigned = 0;
  const summary: Array<{
    id: string;
    companyName: string;
    from: string;
    to: string;
    usedBackup: boolean;
  }> = [];

  for (const docSnap of leadsSnap.docs) {
    const data = docSnap.data();

    if (cutoffDate) {
      const created = getLeadCreatedDate(data);
      if (created && created < cutoffDate) continue;
    }

    scanned++;

    // Skip Won/Lost/Cancelled, Multisite, and LPO leads
    if (['Won', 'Lost', 'Cancelled'].includes(data.customerStatus)) continue;
    if (data.bucket === 'multisite' || data.bucket === 'lpo_network' || data.bucket === 'LPO Network') continue;
    if (data.isLpoLead || data.lpoLeadId) continue;

    const currentAm = typeof data.accountManagerAssigned === 'string' ? data.accountManagerAssigned.trim() : '';
    if (!currentAm) continue;

    const blockedAm = blockedByKey.get(currentAm.toLowerCase());
    if (!blockedAm) continue;

    const resolved =
      resolveAmWithBackup(blockedAm, allAms) || selectAmWithOptionA(poolAms, allAms);

    if (!resolved) {
      console.warn(`Lead ${docSnap.id} (${data.companyName || 'Unknown'}): AM "${currentAm}" is on leave, but no available backup/fallback AM was found.`);
      continue;
    }

    const newAmName = getUserDisplayName(resolved.data);
    if (!newAmName || newAmName.toLowerCase() === currentAm.toLowerCase()) continue;

    const updatePayload: Record<string, any> = {
      accountManagerAssigned: newAmName,
    };
    if (data.salesRepAssigned === data.accountManagerAssigned) {
      updatePayload.salesRepAssigned = newAmName;
    }

    if (!dryRun) {
      await docSnap.ref.update(updatePayload);
    }

    reassigned++;
    summary.push({
      id: docSnap.id,
      companyName: data.companyName || 'Unknown',
      from: currentAm,
      to: newAmName,
      usedBackup: resolved.usedBackup,
    });
    console.log(
      `${dryRun ? '[DRY RUN] Would reassign' : 'Reassigned'} Lead ${docSnap.id} (${data.companyName || 'Unknown'}): "${currentAm}" -> "${newAmName}"${resolved.usedBackup ? ' (Backup AM)' : ' (Fallback AM)'}`
    );
  }

  console.log('\n--- SUMMARY ---');
  console.log(`Leads scanned in scope: ${scanned}`);
  console.log(`Leads ${dryRun ? 'matching for reassignment' : 'reassigned'}: ${reassigned}`);
  if (summary.length > 0) {
    console.log(JSON.stringify(summary, null, 2));
  }
}

main().catch((err) => {
  console.error('Error running reassign-on-leave-am-leads:', err);
  process.exit(1);
});
