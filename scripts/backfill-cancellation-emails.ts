import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

const db = getFirestore(adminApp);

const CANCELLATION_SUBJECT_PREFIXES = [
  'Customer Cancellation:',
  'Customer Retained:',
  'Service Change Completed:',
  'Cancellation Request:',
  'Service Change Request:',
  'Cancellation Notice (Tomorrow):',
];

const CANCELLATION_SUBJECT_SUFFIXES = [
  '- Service Termination Notice',
  '- Save Outcome Confirmed',
  '- Schedule Updated',
];

function isCancellationEmailSubject(subject: unknown): boolean {
  if (typeof subject !== 'string') return false;
  const trimmed = subject.trim();
  return (
    CANCELLATION_SUBJECT_PREFIXES.some((prefix) => trimmed.startsWith(prefix)) ||
    CANCELLATION_SUBJECT_SUFFIXES.some((suffix) => trimmed.endsWith(suffix))
  );
}

function normalizeEmail(val: unknown): string {
  return String(val || '').trim().toLowerCase();
}

function toTimestampMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'object' && val !== null && typeof (val as any).toDate === 'function') {
    return (val as any).toDate().getTime();
  }
  const ms = new Date(String(val)).getTime();
  return Number.isNaN(ms) ? 0 : ms;
}

function isDuplicateEmailRecord(
  existingRecords: Array<Record<string, any>>,
  candidate: { subject: string; recipient: string; sentAt: string; deliveryId: string }
): boolean {
  const candidateMs = toTimestampMs(candidate.sentAt);
  const candidateSubject = candidate.subject.trim();
  const candidateRecipient = normalizeEmail(candidate.recipient);

  return existingRecords.some((rec) => {
    if (rec.id === `backfill_${candidate.deliveryId}` || rec.backfilledFromDeliveryId === candidate.deliveryId) {
      return true;
    }
    const recSubject = String(rec.subject || '').trim();
    if (recSubject !== candidateSubject) return false;

    const recRecipient = normalizeEmail(rec.recipient);
    if (candidateRecipient && recRecipient && recRecipient !== candidateRecipient) return false;

    const recMs = toTimestampMs(rec.sentAt || rec.date || rec.createdAt);
    if (candidateMs && recMs) {
      return Math.abs(recMs - candidateMs) <= 120_000;
    }
    return rec.sentAt === candidate.sentAt;
  });
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run');
  const leadIdArg = args.find((a) => a.startsWith('--lead-id='));
  const filterLeadId = leadIdArg ? leadIdArg.split('=')[1]?.trim() : '';

  console.log(`\n=== Backfill Cancellation Emails (${isDryRun ? 'DRY RUN' : 'LIVE WRITE'}) ===`);
  if (filterLeadId) {
    console.log(`Filtering to leadId: ${filterLeadId}`);
  }

  let query: FirebaseFirestore.Query = db.collection('campaign_deliveries');
  if (filterLeadId) {
    query = query.where('leadId', '==', filterLeadId);
  }

  const snap = await query.get();
  console.log(`Scanned ${snap.size} campaign_deliveries document(s).`);

  const targetCache = new Map<
    string,
    {
      compExists: boolean;
      leadExists: boolean;
      compEmails: Array<Record<string, any>>;
      leadEmails: Array<Record<string, any>>;
    }
  >();

  let matchedCount = 0;
  let skippedNoLeadId = 0;
  let skippedDuplicate = 0;
  let skippedNoTargetDoc = 0;
  let writtenCompanies = 0;
  let writtenLeads = 0;

  const nowIso = new Date().toISOString();

  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    const subject = String(data.subject || '').trim();

    if (!isCancellationEmailSubject(subject)) {
      continue;
    }
    matchedCount++;

    const leadId = String(data.leadId || '').trim();
    if (!leadId) {
      skippedNoLeadId++;
      console.log(`  [SKIP no leadId] delivery=${docSnap.id} subject="${subject}"`);
      continue;
    }

    let cached = targetCache.get(leadId);
    if (!cached) {
      const compRef = db.collection('companies').doc(leadId);
      const leadRef = db.collection('leads').doc(leadId);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

      const [compEmailsSnap, leadEmailsSnap] = await Promise.all([
        compSnap.exists ? compRef.collection('emails').get() : Promise.resolve(null),
        leadSnap.exists ? leadRef.collection('emails').get() : Promise.resolve(null),
      ]);

      cached = {
        compExists: compSnap.exists,
        leadExists: leadSnap.exists,
        compEmails: compEmailsSnap ? compEmailsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [],
        leadEmails: leadEmailsSnap ? leadEmailsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [],
      };
      targetCache.set(leadId, cached);
    }

    if (!cached.compExists && !cached.leadExists) {
      skippedNoTargetDoc++;
      console.log(`  [SKIP missing company/lead] leadId=${leadId} delivery=${docSnap.id} subject="${subject}"`);
      continue;
    }

    const sentAt =
      typeof data.sentAt === 'string' && data.sentAt
        ? data.sentAt
        : data.sentAt?.toDate
        ? data.sentAt.toDate().toISOString()
        : nowIso;
    const recipient = String(data.leadEmail || '').trim();
    const sender = String(data.customFrom || 'ProspectPlus Customer Success Team').trim();
    const status = data.status === 'simulated' ? 'simulated' : 'sent';

    const emailRecord = {
      subject,
      bodyHtml: '',
      sentAt,
      sender,
      recipient,
      status,
      backfilledFromDeliveryId: docSnap.id,
      backfilledAt: nowIso,
    };

    const docId = `backfill_${docSnap.id}`;
    const candidateKey = { subject, recipient, sentAt, deliveryId: docSnap.id };

    let didAnything = false;

    if (cached.compExists) {
      if (isDuplicateEmailRecord(cached.compEmails, candidateKey)) {
        skippedDuplicate++;
      } else {
        didAnything = true;
        writtenCompanies++;
        cached.compEmails.push({ id: docId, ...emailRecord });
        console.log(`  [${isDryRun ? 'DRY-RUN' : 'WRITE'} companies/${leadId}/emails/${docId}] "${subject}" -> ${recipient} (${sentAt})`);
        if (!isDryRun) {
          await db.collection('companies').doc(leadId).collection('emails').doc(docId).set(emailRecord);
        }
      }
    }

    if (cached.leadExists) {
      if (isDuplicateEmailRecord(cached.leadEmails, candidateKey)) {
        skippedDuplicate++;
      } else {
        didAnything = true;
        writtenLeads++;
        cached.leadEmails.push({ id: docId, ...emailRecord });
        console.log(`  [${isDryRun ? 'DRY-RUN' : 'WRITE'} leads/${leadId}/emails/${docId}] "${subject}" -> ${recipient} (${sentAt})`);
        if (!isDryRun) {
          await db.collection('leads').doc(leadId).collection('emails').doc(docId).set(emailRecord);
        }
      }
    }

    if (!didAnything) {
      console.log(`  [SKIP duplicate] leadId=${leadId} delivery=${docSnap.id} subject="${subject}"`);
    }
  }

  console.log('\n=== Summary ===');
  console.log(`Mode:                   ${isDryRun ? 'DRY RUN (no writes)' : 'LIVE'}`);
  console.log(`Matched deliveries:     ${matchedCount}`);
  console.log(`Skipped (no leadId):    ${skippedNoLeadId}`);
  console.log(`Skipped (no target):    ${skippedNoTargetDoc}`);
  console.log(`Skipped (duplicate):    ${skippedDuplicate}`);
  console.log(`companies/*/emails:     ${writtenCompanies}`);
  console.log(`leads/*/emails:         ${writtenLeads}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('[Backfill Error]:', err);
    process.exit(1);
  });
