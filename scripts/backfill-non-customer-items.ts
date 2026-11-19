import { adminApp } from '../src/lib/firebase-admin';
import { FieldValue } from 'firebase-admin/firestore';
import { DEFAULT_CHART_OF_ACCOUNTS } from '../src/lib/accounting-types';
import { buildCreditMemoJournalEntry } from '../src/lib/accounting-server';
import {
  DEFAULT_NON_CUSTOMER_ITEMS,
  isNonCustomerLineItem,
} from '../src/lib/non-customer-items-types';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const db = adminApp.firestore();

  console.log(`[NonCustomerItems Backfill] Starting (dryRun=${dryRun})...`);

  // 1. Seed Chart of Accounts (4600, 5200)
  const targetCoaCodes = ['4600', '5200'];
  const coaAccounts = DEFAULT_CHART_OF_ACCOUNTS.filter((a) => targetCoaCodes.includes(a.code));
  if (!dryRun) {
    const batch = db.batch();
    for (const acc of coaAccounts) {
      batch.set(
        db.collection('chart_of_accounts').doc(acc.code),
        { ...acc, updatedAt: new Date().toISOString() },
        { merge: true }
      );
    }
    await batch.commit();
  }
  console.log(`  - Chart of Accounts (${targetCoaCodes.join(', ')}): ${coaAccounts.length} accounts ${dryRun ? 'would be seeded' : 'seeded'}.`);

  // 2. Seed non_customer_items
  if (!dryRun) {
    const batch = db.batch();
    const now = FieldValue.serverTimestamp();
    for (const item of DEFAULT_NON_CUSTOMER_ITEMS) {
      batch.set(
        db.collection('non_customer_items').doc(item.id),
        { ...item, createdAt: now, updatedAt: now },
        { merge: true }
      );
    }
    await batch.commit();
  }
  console.log(`  - non_customer_items: ${DEFAULT_NON_CUSTOMER_ITEMS.length} items ${dryRun ? 'would be seeded' : 'seeded'}.`);

  // 3. Re-map GL Journal Entries for customer_credit_memos containing non-customer items
  const cmSnap = await db.collection('customer_credit_memos').get();
  let cmMatched = 0;
  let cmJeUpdated = 0;
  let batch = db.batch();
  let batchOps = 0;

  for (const doc of cmSnap.docs) {
    const data = doc.data() || {};
    const lines = Array.isArray(data.lines) ? data.lines : [];
    const hasNonCustomer = lines.some((l: any) =>
      isNonCustomerLineItem(l?.itemName || l?.item || l?.service)
    );
    if (!hasNonCustomer) continue;

    cmMatched++;
    const amountIncGst = Number(data.amountIncGst || 0);
    if (amountIncGst <= 0) continue;

    const je = buildCreditMemoJournalEntry({
      creditMemoDocId: doc.id,
      creditMemoNumber: String(data.creditMemoNumber || doc.id),
      creditDate: String(data.creditDate || ''),
      creditMonth: String(data.creditMonth || ''),
      linkedInvoiceId: String(data.cleanInvoiceId || data.invoiceDocumentNumber || ''),
      linkedBillId: String(data.linkedBillId || ''),
      companyId: String(data.linkedCompanyId || ''),
      customerId: String(data.customerInternalId || ''),
      customerName: String(data.companyName || ''),
      franchiseeId: String(data.franchiseeId || ''),
      franchiseeName: String(data.franchiseeName || ''),
      amountExGst: Number(data.amountExGst || 0),
      gstAmount: Number(data.gstAmount || 0),
      amountIncGst,
      lines,
    });

    if (!dryRun) {
      batch.set(db.collection('gl_journal_entries').doc(je.id), je, { merge: true });
      batchOps++;
      if (batchOps >= 400) {
        await batch.commit();
        batch = db.batch();
        batchOps = 0;
      }
    }
    cmJeUpdated++;
  }

  if (!dryRun && batchOps > 0) {
    await batch.commit();
  }
  console.log(`  - Credit Memo GL Journal Entries: ${cmMatched} non-customer credit memos found, ${cmJeUpdated} JEs ${dryRun ? 'would be updated' : 'updated'} to GL 5200.`);
  console.log('[NonCustomerItems Backfill] Done.');
}

main().catch((err) => {
  console.error('[NonCustomerItems Backfill] Failed:', err);
  process.exit(1);
});
