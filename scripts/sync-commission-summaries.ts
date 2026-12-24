/**
 * Sync / Recalculate Franchisee Commission Summaries
 *
 * Scans all franchisee_bills grouped by billingMonth,
 * determines paid vs awaiting bills using the canonical isBillPaid helper
 * (which properly handles "Paid in Full", "Paid", explicit payments, etc.),
 * and updates each document in `franchisee_commission_summaries/{month}`.
 *
 * Usage:
 *   npx tsx --env-file=.env.local scripts/sync-commission-summaries.ts
 */

import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  isBillPaid,
  isBillVoided,
  isBillCredited,
  getEffectiveBillPayableIncGst,
  getEffectiveBillPayableExGst,
  formatBillingMonth,
  computeMoMDelta,
  inferFranchiseeState,
  getPreviousMonth,
  FranchiseeLeagueRow
} from '../src/components/franchisee-commission/commission-utils';
import { FranchiseeBill } from '../src/lib/accounting-types';
import { invalidateCommissionCache } from '../src/lib/commission-server';

const db = getFirestore(adminApp);

interface MonthBillStats {
  month: string;
  bills: FranchiseeBill[];
}

export async function recalculateAllCommissionSummaries(): Promise<{
  success: boolean;
  monthsProcessed: string[];
  totalBillsProcessed: number;
}> {
  console.log('='.repeat(70));
  console.log('🚀 RECALCULATING FRANCHISEE COMMISSION SUMMARIES');
  console.log('='.repeat(70));

  // 1. Get all distinct billing months from existing summaries AND live franchisee_bills
  const [summarySnap, billsMonthsSnap] = await Promise.all([
    db.collection('franchisee_commission_summaries').get(),
    db.collection('franchisee_bills').select('billingMonth').get(),
  ]);

  const monthSet = new Set<string>();
  summarySnap.docs.forEach((d) => {
    if (/^\d{4}-\d{2}$/.test(d.id)) monthSet.add(d.id);
  });
  billsMonthsSnap.docs.forEach((d) => {
    const m = String(d.data()?.billingMonth || '').trim();
    if (/^\d{4}-\d{2}$/.test(m)) monthSet.add(m);
  });

  let availableMonths = Array.from(monthSet).sort();

  if (availableMonths.length === 0) {
    // Fallback default range
    availableMonths = [
      '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12',
      '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
      '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'
    ];
  }

  console.log(`Found ${availableMonths.length} billing months to process: ${availableMonths.join(', ')}`);

  // Cache of bills per month so we can easily calculate prior month MoM deltas
  const monthBillsMap = new Map<string, FranchiseeBill[]>();
  let totalBillsProcessed = 0;

  for (const m of availableMonths) {
    console.log(`\n⏳ Fetching bills for month ${m}...`);
    const snap = await db.collection('franchisee_bills').where('billingMonth', '==', m).get();
    const bills: FranchiseeBill[] = [];

    snap.docs.forEach((doc) => {
      const data = doc.data() as FranchiseeBill;
      if (!isBillVoided(data)) {
        bills.push({ ...data, id: doc.id });
      }
    });

    monthBillsMap.set(m, bills);
    totalBillsProcessed += bills.length;
    console.log(`   • ${bills.length} active bills retrieved for ${m}.`);
  }

  console.log(`\n📊 Total active bills retrieved across all months: ${totalBillsProcessed}`);
  console.log('🔄 Aggregating metrics and updating franchisee_commission_summaries...');

  const monthsProcessed: string[] = [];

  for (let i = 0; i < availableMonths.length; i++) {
    const m = availableMonths[i];
    const priorM = i > 0 ? availableMonths[i - 1] : getPreviousMonth(m);
    const bills = monthBillsMap.get(m) || [];
    const priorBills = monthBillsMap.get(priorM) || [];

    // Prior month metrics for MoM deltas (net of bill credits)
    const priorFranMap = new Map<string, number>();
    for (const pb of priorBills) {
      const fid = String(pb.franchiseeId || pb.franchiseeName || 'UNKNOWN').trim();
      const pComm = getEffectiveBillPayableExGst(pb);
      priorFranMap.set(fid, (priorFranMap.get(fid) || 0) + pComm);
    }

    let customerInvoicedExGst = 0;
    let totalCommissionExGst = 0;
    let totalCommissionIncGst = 0;
    let totalBillCreditsExGst = 0;
    let totalBillCreditsIncGst = 0;
    let pendingClawbackIncGst = 0;
    let paidCommissionIncGst = 0;
    let awaitingCommissionIncGst = 0;
    let franchisorRetainedExGst = 0;
    let billsCount = 0;
    let paidBillsCount = 0;
    let awaitingBillsCount = 0;
    let creditedBillsCount = 0;
    let sumRate = 0;

    const franMap = new Map<
      string,
      {
        franchiseeId: string;
        franchiseeName: string;
        rates: number[];
        billsCount: number;
        paidBillsCount: number;
        awaitingBillsCount: number;
        creditedBillsCount: number;
        customerInvoicedExGst: number;
        totalCommissionExGst: number;
        totalCommissionIncGst: number;
        totalBillCreditsExGst: number;
        totalBillCreditsIncGst: number;
        pendingClawbackIncGst: number;
        paidCommissionIncGst: number;
        awaitingCommissionIncGst: number;
        franchisorRetainedExGst: number;
      }
    >();

    for (const b of bills) {
      const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
      const commSub = Number(b.billSubtotalExGst || 0);
      const commTot = Number(b.billTotalIncGst || 0);
      const bcEx = Number((b as any).billCreditTotalExGst || 0);
      const bcInc = Number((b as any).billCreditTotalIncGst || 0);
      const netPayableInc = getEffectiveBillPayableIncGst(b);
      const clawbackInc = Number((b as any).postTransferClawbackIncGst || 0);
      const margin = Number(b.franchisorRetainedExGst || 0);
      const rate = Number(b.commissionRatePercent || 0);
      const isCredited = isBillCredited(b);
      const isPaid = !isCredited && isBillPaid(b);

      customerInvoicedExGst += custSub;
      totalCommissionExGst += commSub;
      totalCommissionIncGst += commTot;
      totalBillCreditsExGst += bcEx;
      totalBillCreditsIncGst += bcInc;
      pendingClawbackIncGst += clawbackInc;
      franchisorRetainedExGst += margin;
      billsCount += 1;
      sumRate += rate;

      if (isCredited) {
        creditedBillsCount += 1;
      } else if (isPaid) {
        paidBillsCount += 1;
        paidCommissionIncGst += netPayableInc;
      } else {
        awaitingBillsCount += 1;
        awaitingCommissionIncGst += netPayableInc;
      }

      const franId = String(b.franchiseeId || b.franchiseeName || 'UNKNOWN').trim();
      const franName = String(b.franchiseeName || b.franchiseeId || 'Unassigned').trim();

      if (!franMap.has(franId)) {
        franMap.set(franId, {
          franchiseeId: franId,
          franchiseeName: franName,
          rates: [],
          billsCount: 0,
          paidBillsCount: 0,
          awaitingBillsCount: 0,
          creditedBillsCount: 0,
          customerInvoicedExGst: 0,
          totalCommissionExGst: 0,
          totalCommissionIncGst: 0,
          totalBillCreditsExGst: 0,
          totalBillCreditsIncGst: 0,
          pendingClawbackIncGst: 0,
          paidCommissionIncGst: 0,
          awaitingCommissionIncGst: 0,
          franchisorRetainedExGst: 0,
        });
      }

      const fEntry = franMap.get(franId)!;
      fEntry.billsCount += 1;
      fEntry.customerInvoicedExGst += custSub;
      fEntry.totalCommissionExGst += commSub;
      fEntry.totalCommissionIncGst += commTot;
      fEntry.totalBillCreditsExGst += bcEx;
      fEntry.totalBillCreditsIncGst += bcInc;
      fEntry.pendingClawbackIncGst += clawbackInc;
      fEntry.franchisorRetainedExGst += margin;
      if (rate > 0) fEntry.rates.push(rate);

      if (isCredited) {
        fEntry.creditedBillsCount += 1;
      } else if (isPaid) {
        fEntry.paidBillsCount += 1;
        fEntry.paidCommissionIncGst += netPayableInc;
      } else {
        fEntry.awaitingBillsCount += 1;
        fEntry.awaitingCommissionIncGst += netPayableInc;
      }
    }

    const retainedMarginPercent =
      customerInvoicedExGst > 0
        ? Number(((franchisorRetainedExGst / customerInvoicedExGst) * 100).toFixed(1))
        : 0;
    const avgRate = billsCount > 0 ? Number((sumRate / billsCount).toFixed(1)) : 70;

    // Build Franchisee League Rows
    const leagueRows: FranchiseeLeagueRow[] = [];
    const franchiseeSummaries: Record<string, any> = {};

    franMap.forEach((entry) => {
      const priorComm = priorFranMap.get(entry.franchiseeId) || 0;
      const franAvgRate =
        entry.rates.length > 0
          ? Math.round(entry.rates.reduce((a, b) => a + b, 0) / entry.rates.length)
          : 70;
      const franMarginPct =
        entry.customerInvoicedExGst > 0
          ? Number(((entry.franchisorRetainedExGst / entry.customerInvoicedExGst) * 100).toFixed(1))
          : 0;

      const franNetEx = Number(Math.max(0, entry.totalCommissionExGst - entry.totalBillCreditsExGst).toFixed(2));
      const franNetInc = Number(Math.max(0, entry.totalCommissionIncGst - entry.totalBillCreditsIncGst).toFixed(2));

      const leagueRow: FranchiseeLeagueRow = {
        franchiseeId: entry.franchiseeId,
        franchiseeName: entry.franchiseeName,
        state: inferFranchiseeState(entry.franchiseeName),
        defaultCommissionRatePercent: franAvgRate,
        billsCount: entry.billsCount,
        paidBillsCount: entry.paidBillsCount,
        awaitingBillsCount: entry.awaitingBillsCount,
        creditedBillsCount: entry.creditedBillsCount,
        customerInvoicedExGst: Number(entry.customerInvoicedExGst.toFixed(2)),
        totalCommissionExGst: Number(entry.totalCommissionExGst.toFixed(2)),
        totalCommissionIncGst: Number(entry.totalCommissionIncGst.toFixed(2)),
        totalBillCreditsExGst: Number(entry.totalBillCreditsExGst.toFixed(2)),
        totalBillCreditsIncGst: Number(entry.totalBillCreditsIncGst.toFixed(2)),
        netCommissionPayableExGst: franNetEx,
        netCommissionPayableIncGst: franNetInc,
        paidCommissionIncGst: Number(entry.paidCommissionIncGst.toFixed(2)),
        awaitingCommissionIncGst: Number(entry.awaitingCommissionIncGst.toFixed(2)),
        franchisorRetainedExGst: Number(entry.franchisorRetainedExGst.toFixed(2)),
        retainedMarginPercent: franMarginPct,
        momCommissionDelta: computeMoMDelta(franNetEx, priorComm),
      };

      leagueRows.push(leagueRow);

      const summaryPayload = {
        customerInvoicedExGst: Number(entry.customerInvoicedExGst.toFixed(2)),
        totalCommissionExGst: Number(entry.totalCommissionExGst.toFixed(2)),
        totalCommissionIncGst: Number(entry.totalCommissionIncGst.toFixed(2)),
        totalBillCreditsExGst: Number(entry.totalBillCreditsExGst.toFixed(2)),
        totalBillCreditsIncGst: Number(entry.totalBillCreditsIncGst.toFixed(2)),
        netCommissionPayableExGst: franNetEx,
        netCommissionPayableIncGst: franNetInc,
        pendingClawbackIncGst: Number(entry.pendingClawbackIncGst.toFixed(2)),
        paidCommissionIncGst: Number(entry.paidCommissionIncGst.toFixed(2)),
        awaitingCommissionIncGst: Number(entry.awaitingCommissionIncGst.toFixed(2)),
        franchisorRetainedExGst: Number(entry.franchisorRetainedExGst.toFixed(2)),
        billsCount: entry.billsCount,
        paidBillsCount: entry.paidBillsCount,
        awaitingBillsCount: entry.awaitingBillsCount,
        creditedBillsCount: entry.creditedBillsCount,
      };

      franchiseeSummaries[entry.franchiseeId] = summaryPayload;
      if (entry.franchiseeName && entry.franchiseeName !== entry.franchiseeId) {
        franchiseeSummaries[entry.franchiseeName.toLowerCase()] = summaryPayload;
      }
    });

    leagueRows.sort(
      (a, b) =>
        (b.netCommissionPayableExGst ?? b.totalCommissionExGst) -
        (a.netCommissionPayableExGst ?? a.totalCommissionExGst)
    );

    const docPayload = {
      month: m,
      formattedMonth: formatBillingMonth(m),
      customerInvoicedExGst: Number(customerInvoicedExGst.toFixed(2)),
      totalCommissionExGst: Number(totalCommissionExGst.toFixed(2)),
      totalCommissionIncGst: Number(totalCommissionIncGst.toFixed(2)),
      totalBillCreditsExGst: Number(totalBillCreditsExGst.toFixed(2)),
      totalBillCreditsIncGst: Number(totalBillCreditsIncGst.toFixed(2)),
      netCommissionPayableExGst: Number(Math.max(0, totalCommissionExGst - totalBillCreditsExGst).toFixed(2)),
      netCommissionPayableIncGst: Number(Math.max(0, totalCommissionIncGst - totalBillCreditsIncGst).toFixed(2)),
      pendingClawbackIncGst: Number(pendingClawbackIncGst.toFixed(2)),
      paidCommissionIncGst: Number(paidCommissionIncGst.toFixed(2)),
      awaitingCommissionIncGst: Number(awaitingCommissionIncGst.toFixed(2)),
      franchisorRetainedExGst: Number(franchisorRetainedExGst.toFixed(2)),
      retainedMarginPercent,
      billsCount,
      paidBillsCount,
      awaitingBillsCount,
      creditedBillsCount,
      averageCommissionRate: avgRate,
      leagueRows,
      franchiseeSummaries,
      updatedAt: new Date().toISOString(),
    };

    await db.collection('franchisee_commission_summaries').doc(m).set(docPayload);
    monthsProcessed.push(m);

    const paidPct = billsCount > 0 ? ((paidBillsCount / billsCount) * 100).toFixed(1) : '0';
    console.log(
      `   ✅ [${m}] Bills: ${billsCount} | Paid: ${paidBillsCount} (${paidPct}%, $${paidCommissionIncGst.toFixed(2)}) | Awaiting: ${awaitingBillsCount} ($${awaitingCommissionIncGst.toFixed(2)})`
    );
  }

  // Clear in-memory server cache
  invalidateCommissionCache();

  console.log('\n' + '='.repeat(70));
  console.log(`🎉 ALL ${monthsProcessed.length} MONTHLY SUMMARIES SUCCESSFULLY UPDATED!`);
  console.log('='.repeat(70));

  return {
    success: true,
    monthsProcessed,
    totalBillsProcessed,
  };
}

if (process.argv[1]?.endsWith('sync-commission-summaries.ts')) {
  recalculateAllCommissionSummaries()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Fatal error during recalculation:', err);
      process.exit(1);
    });
}
