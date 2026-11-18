import { backfillFuelSurchargeHistory } from '../src/lib/fuel-surcharge-history-server';

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  console.log(`[Backfill] Starting fuel surcharge history backfill (dryRun=${dryRun})...`);
  const result = await backfillFuelSurchargeHistory({ dryRun });
  console.log('[Backfill] Completed:', JSON.stringify(result, null, 2));
}

main().catch(err => {
  console.error('[Backfill] Failed:', err);
  process.exit(1);
});
