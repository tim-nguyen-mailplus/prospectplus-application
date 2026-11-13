import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  ChartOfAccountDoc,
  compareFranchiseeBillsByInvoiceDateDesc,
  parseAccountingDateMs,
} from '@/lib/accounting-types';
import {
  getCachedOrFreshAccountingOverview,
  getChartOfAccountsOverview,
} from '@/lib/accounting-server';
import {
  buildHistoricalMoMSeries,
  buildFranchiseeLeagueRows,
  computeMonthlyCommissionSummary,
  isBillPaid,
  isBillVoided,
} from '@/components/franchisee-commission/commission-utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const monthFilter = (searchParams.get('month') || 'all').trim();
    const franchiseeFilter = (searchParams.get('franchiseeId') || 'all').trim();
    const statusFilter = (searchParams.get('status') || 'all').trim();
    const includeBills = searchParams.get('includeBills') !== 'false';
    const mode = (searchParams.get('mode') || 'standard').trim().toLowerCase();
    const includeJournals = searchParams.get('includeJournals') !== 'false';
    const forceRefresh =
      searchParams.get('refresh') === '1' || searchParams.get('refresh') === 'true';

    // Fast-path for Chart of Accounts & General Ledger (mode=coa):
    // Streams/reads only Chart of Accounts, summaries, and scoped GL entries without loading all franchisee_bills.
    if (mode === 'coa') {
      const coaOverview = await getChartOfAccountsOverview(db, {
        monthFilter,
        franchiseeFilter,
        includeJournals,
        forceRefresh,
      });

      return NextResponse.json({
        success: true,
        ...coaOverview,
      });
    }

    // 1. Fetch Chart of Accounts, Franchisee Bills, and GL Journal Entries via in-memory cached helper
    const { coaList, allBills, allJournalEntries, availableMonths: helperMonths } =
      await getCachedOrFreshAccountingOverview(db, { forceRefresh });

    // Collect available billing months across all bills, journal entries, and helper cache
    const availableMonthsSet = new Set<string>(helperMonths || []);
    allBills.forEach((b) => {
      if (b.billingMonth && /^\d{4}-\d{2}$/.test(b.billingMonth)) {
        availableMonthsSet.add(b.billingMonth);
      }
    });
    allJournalEntries.forEach((je) => {
      if (je.billingMonth && /^\d{4}-\d{2}$/.test(je.billingMonth)) {
        availableMonthsSet.add(je.billingMonth);
      }
    });
    const availableMonths = Array.from(availableMonthsSet).sort((a, b) => b.localeCompare(a));

    // Filter bills by month, franchisee, and status
    const filteredBills = allBills
      .filter((b) => {
        if (b.status === 'Voided') return false;
        if (monthFilter !== 'all' && b.billingMonth !== monthFilter) return false;
        if (
          franchiseeFilter !== 'all' &&
          String(b.franchiseeId) !== franchiseeFilter &&
          String(b.franchiseeName || '').toLowerCase() !== franchiseeFilter.toLowerCase()
        ) {
          return false;
        }
        if (statusFilter !== 'all') {
          if (statusFilter === 'paid' && b.status !== 'Paid') return false;
          if (statusFilter === 'awaiting' && b.status !== 'Awaiting Customer Payment') return false;
        }
        return true;
      });

    if (includeBills) {
      filteredBills.sort(compareFranchiseeBillsByInvoiceDateDesc);
    }

    // Filter journal entries by month and franchisee
    const filteredJournalEntries = allJournalEntries
      .filter((je) => {
        if (je.status === 'Voided') return false;
        if (monthFilter !== 'all' && je.billingMonth !== monthFilter) return false;
        if (
          franchiseeFilter !== 'all' &&
          String(je.franchiseeId) !== franchiseeFilter &&
          String(je.franchiseeName || '').toLowerCase() !== franchiseeFilter.toLowerCase()
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => {
        const diff =
          (parseAccountingDateMs(b.entryDate) || parseAccountingDateMs(b.billingMonth)) -
          (parseAccountingDateMs(a.entryDate) || parseAccountingDateMs(a.billingMonth));
        if (diff !== 0) return diff;
        return String(b.linkedInvoiceId || '').localeCompare(String(a.linkedInvoiceId || ''));
      });

    // Compute Executive KPIs from filteredBills
    let totalInvoicedExGst = 0;
    let totalInvoicedGst = 0;
    let totalInvoicedIncGst = 0;
    let totalCustomerPaidExGst = 0;
    let totalCustomerPaidIncGst = 0;
    let totalReceivablesIncGst = 0;

    let totalBillsRaisedExGst = 0;
    let totalBillsRaisedGst = 0;
    let totalBillsRaisedIncGst = 0;
    let totalBillsPaidExGst = 0;
    let totalBillsPaidIncGst = 0;
    let totalBillsPayableIncGst = 0;

    let totalFranchisorRetainedExGst = 0;
    let realizedFranchisorRetainedExGst = 0;

    let paidBillsCount = 0;
    let awaitingBillsCount = 0;

    for (const b of filteredBills) {
      const custSub = Number(b.customerInvoiceSubtotalExGst || 0);
      const custGst = Number(b.customerInvoiceGstTotal || 0);
      const custTot = Number(b.customerInvoiceTotalIncGst || 0);

      const billSub = Number(b.billSubtotalExGst || 0);
      const billGst = Number(b.billGstTotal || 0);
      const billTot = Number(b.billTotalIncGst || 0);
      const margin = Number(b.franchisorRetainedExGst || 0);

      totalInvoicedExGst += custSub;
      totalInvoicedGst += custGst;
      totalInvoicedIncGst += custTot;

      totalBillsRaisedExGst += billSub;
      totalBillsRaisedGst += billGst;
      totalBillsRaisedIncGst += billTot;
      totalFranchisorRetainedExGst += margin;

      if (isBillPaid(b)) {
        paidBillsCount++;
        totalCustomerPaidExGst += custSub;
        totalCustomerPaidIncGst += custTot;
        totalBillsPaidExGst += billSub;
        totalBillsPaidIncGst += billTot;
        realizedFranchisorRetainedExGst += margin;
      } else {
        awaitingBillsCount++;
        totalReceivablesIncGst += custTot;
        totalBillsPayableIncGst += billTot;
      }
    }

    // Compute Chart of Accounts Balances from filteredJournalEntries
    const accountBalancesMap = new Map<
      string,
      ChartOfAccountDoc & {
        totalDebit: number;
        totalCredit: number;
        netBalance: number;
        transactionCount: number;
      }
    >();

    for (const acc of coaList) {
      accountBalancesMap.set(acc.code, {
        ...acc,
        totalDebit: 0,
        totalCredit: 0,
        netBalance: 0,
        transactionCount: 0,
      });
    }

    for (const je of filteredJournalEntries) {
      for (const line of je.lines || []) {
        const code = String(line.accountCode || '').trim();
        if (!code) continue;
        let entry = accountBalancesMap.get(code);
        if (!entry) {
          entry = {
            code,
            name: line.accountName || `Account ${code}`,
            type: line.accountType || 'Revenue',
            normalBalance:
              line.accountType === 'Asset' || line.accountType === 'Expense' ? 'Debit' : 'Credit',
            category: 'Custom Account',
            description: '',
            isActive: true,
            totalDebit: 0,
            totalCredit: 0,
            netBalance: 0,
            transactionCount: 0,
          };
          accountBalancesMap.set(code, entry);
        }

        const d = Number(line.debit || 0);
        const c = Number(line.credit || 0);
        entry.totalDebit = Number((entry.totalDebit + d).toFixed(2));
        entry.totalCredit = Number((entry.totalCredit + c).toFixed(2));
        entry.transactionCount += 1;
        entry.netBalance =
          entry.normalBalance === 'Debit'
            ? Number((entry.totalDebit - entry.totalCredit).toFixed(2))
            : Number((entry.totalCredit - entry.totalDebit).toFixed(2));
      }
    }

    // Fast-path for Chart of Accounts & General Ledger (mode=coa):
    // Skips heavy Money Flow Trend, Franchisee League table, historical MoM series,
    // and bill sanitization loops, delivering balances and Trial Balance KPIs in milliseconds.
    if (mode === 'coa') {
      const balancesList = Array.from(accountBalancesMap.values()).sort((a, b) =>
        a.code.localeCompare(b.code)
      );

      const sumTotalDebits = balancesList.reduce((sum, a) => sum + (a.totalDebit || 0), 0);
      const sumTotalCredits = balancesList.reduce((sum, a) => sum + (a.totalCredit || 0), 0);
      const trialBalanceVariance = Math.abs(sumTotalDebits - sumTotalCredits);

      let totalAssets = 0;
      let totalLiabilities = 0;
      let totalRevenue = 0;
      let totalExpenses = 0;

      for (const a of balancesList) {
        if (a.type === 'Asset') totalAssets += a.netBalance;
        else if (a.type === 'Liability') totalLiabilities += a.netBalance;
        else if (a.type === 'Revenue') totalRevenue += a.netBalance;
        else if (a.type === 'Expense') totalExpenses += a.netBalance;
      }

      const glSummary = {
        totalDebits: Number(sumTotalDebits.toFixed(2)),
        totalCredits: Number(sumTotalCredits.toFixed(2)),
        trialBalanceVariance: Number(trialBalanceVariance.toFixed(2)),
        isBalanced: trialBalanceVariance < 0.05,
        totalAssets: Number(totalAssets.toFixed(2)),
        totalLiabilities: Number(totalLiabilities.toFixed(2)),
        totalRevenue: Number(totalRevenue.toFixed(2)),
        totalExpenses: Number(totalExpenses.toFixed(2)),
        netOperatingIncome: Number((totalRevenue - totalExpenses).toFixed(2)),
        totalJournalEntriesCount: filteredJournalEntries.length,
        activeAccountsCount: balancesList.filter((a) => a.transactionCount > 0).length,
      };

      return NextResponse.json({
        success: true,
        availableMonths,
        glSummary,
        accountBalances: balancesList,
        journalEntries: includeJournals ? filteredJournalEntries.slice(0, 50) : [],
      });
    }

    // Compute Monthly Money Flow Trend across all non-voided bills
    const monthlyMap = new Map<
      string,
      {
        month: string;
        invoicedExGst: number;
        customerPaidIncGst: number;
        franchiseeCommissionExGst: number;
        franchiseePaidExGst: number;
        franchisorMarginExGst: number;
        invoicesCount: number;
      }
    >();

    for (const b of allBills) {
      if (b.status === 'Voided') continue;
      if (
        franchiseeFilter !== 'all' &&
        String(b.franchiseeId) !== franchiseeFilter &&
        String(b.franchiseeName || '').toLowerCase() !== franchiseeFilter.toLowerCase()
      ) {
        continue;
      }
      const m = b.billingMonth || 'Unknown';
      const cur = monthlyMap.get(m) || {
        month: m,
        invoicedExGst: 0,
        customerPaidIncGst: 0,
        franchiseeCommissionExGst: 0,
        franchiseePaidExGst: 0,
        franchisorMarginExGst: 0,
        invoicesCount: 0,
      };
      cur.invoicedExGst = Number((cur.invoicedExGst + (b.customerInvoiceSubtotalExGst || 0)).toFixed(2));
      cur.franchiseeCommissionExGst = Number(
        (cur.franchiseeCommissionExGst + (b.billSubtotalExGst || 0)).toFixed(2)
      );
      cur.franchisorMarginExGst = Number(
        (cur.franchisorMarginExGst + (b.franchisorRetainedExGst || 0)).toFixed(2)
      );
      if (isBillPaid(b)) {
        cur.customerPaidIncGst = Number(
          (cur.customerPaidIncGst + (b.customerInvoiceTotalIncGst || 0)).toFixed(2)
        );
        cur.franchiseePaidExGst = Number(
          (cur.franchiseePaidExGst + (b.billSubtotalExGst || 0)).toFixed(2)
        );
      }
      cur.invoicesCount += 1;
      monthlyMap.set(m, cur);
    }

    const monthlyTrend = Array.from(monthlyMap.values()).sort((a, b) =>
      a.month.localeCompare(b.month)
    );

    // Compute Franchisee Commission Summaries
    const franSummaryMap = new Map<
      string,
      {
        franchiseeId: string;
        franchiseeName: string;
        defaultCommissionRatePercent: number;
        billsCount: number;
        paidBillsCount: number;
        awaitingBillsCount: number;
        customerInvoicedExGst: number;
        totalCommissionExGst: number;
        totalCommissionIncGst: number;
        paidCommissionIncGst: number;
        awaitingCommissionIncGst: number;
        franchisorRetainedExGst: number;
      }
    >();

    for (const b of filteredBills) {
      const key = String(b.franchiseeId || b.franchiseeName || 'UNASSIGNED');
      const cur = franSummaryMap.get(key) || {
        franchiseeId: b.franchiseeId,
        franchiseeName: b.franchiseeName,
        defaultCommissionRatePercent: Math.round((b.franchiseeDefaultCommissionRate || 0.7) * 100),
        billsCount: 0,
        paidBillsCount: 0,
        awaitingBillsCount: 0,
        customerInvoicedExGst: 0,
        totalCommissionExGst: 0,
        totalCommissionIncGst: 0,
        paidCommissionIncGst: 0,
        awaitingCommissionIncGst: 0,
        franchisorRetainedExGst: 0,
      };
      cur.billsCount += 1;
      if (isBillPaid(b)) {
        cur.paidBillsCount += 1;
        cur.paidCommissionIncGst = Number(
          (cur.paidCommissionIncGst + (b.billTotalIncGst || 0)).toFixed(2)
        );
      } else {
        cur.awaitingBillsCount += 1;
        cur.awaitingCommissionIncGst = Number(
          (cur.awaitingCommissionIncGst + (b.billTotalIncGst || 0)).toFixed(2)
        );
      }
      cur.customerInvoicedExGst = Number(
        (cur.customerInvoicedExGst + (b.customerInvoiceSubtotalExGst || 0)).toFixed(2)
      );
      cur.totalCommissionExGst = Number(
        (cur.totalCommissionExGst + (b.billSubtotalExGst || 0)).toFixed(2)
      );
      cur.totalCommissionIncGst = Number(
        (cur.totalCommissionIncGst + (b.billTotalIncGst || 0)).toFixed(2)
      );
      cur.franchisorRetainedExGst = Number(
        (cur.franchisorRetainedExGst + (b.franchisorRetainedExGst || 0)).toFixed(2)
      );
      franSummaryMap.set(key, cur);
    }

    const franchiseeSummaries = Array.from(franSummaryMap.values()).sort(
      (a, b) => b.totalCommissionExGst - a.totalCommissionExGst
    );

    // Compute specialized Franchisee Commission summaries on the server
    const historicalSeries = buildHistoricalMoMSeries(allBills, franchiseeFilter);
    const leagueRows = buildFranchiseeLeagueRows(allBills, monthFilter);
    const commissionSummary = computeMonthlyCommissionSummary(allBills, monthFilter, franchiseeFilter);

    // Sanitize bills: strip heavy nested lines and lineItems arrays that inflate JSON payload by 90%
    const MAX_BILLS_PER_RESPONSE = 6000;
    const totalMatchingBills = filteredBills.length;
    const isCapped = includeBills && filteredBills.length > MAX_BILLS_PER_RESPONSE;
    const billsSlice = isCapped ? filteredBills.slice(0, MAX_BILLS_PER_RESPONSE) : filteredBills;

    const sanitizedBills = includeBills
      ? billsSlice.map((b) => {
          const { lines, lineItems, ...rest } = b as any;
          return rest;
        })
      : [];

    // Compute Authoritative General Ledger & Trial Balance telemetry
    const balancesList = Array.from(accountBalancesMap.values()).sort((a, b) =>
      a.code.localeCompare(b.code)
    );

    const sumTotalDebits = balancesList.reduce((sum, a) => sum + (a.totalDebit || 0), 0);
    const sumTotalCredits = balancesList.reduce((sum, a) => sum + (a.totalCredit || 0), 0);
    const trialBalanceVariance = Math.abs(sumTotalDebits - sumTotalCredits);

    let totalAssets = 0;
    let totalLiabilities = 0;
    let totalRevenue = 0;
    let totalExpenses = 0;

    for (const a of balancesList) {
      if (a.type === 'Asset') totalAssets += a.netBalance;
      else if (a.type === 'Liability') totalLiabilities += a.netBalance;
      else if (a.type === 'Revenue') totalRevenue += a.netBalance;
      else if (a.type === 'Expense') totalExpenses += a.netBalance;
    }

    const glSummary = {
      totalDebits: Number(sumTotalDebits.toFixed(2)),
      totalCredits: Number(sumTotalCredits.toFixed(2)),
      trialBalanceVariance: Number(trialBalanceVariance.toFixed(2)),
      isBalanced: trialBalanceVariance < 0.05,
      totalAssets: Number(totalAssets.toFixed(2)),
      totalLiabilities: Number(totalLiabilities.toFixed(2)),
      totalRevenue: Number(totalRevenue.toFixed(2)),
      totalExpenses: Number(totalExpenses.toFixed(2)),
      netOperatingIncome: Number((totalRevenue - totalExpenses).toFixed(2)),
      totalJournalEntriesCount: filteredJournalEntries.length,
      activeAccountsCount: balancesList.filter((a) => a.transactionCount > 0).length,
    };

    return NextResponse.json({
      success: true,
      availableMonths,
      glSummary,
      kpis: {
        totalInvoicesCount: filteredBills.length,
        paidBillsCount,
        awaitingBillsCount,
        totalInvoicedExGst: Number(totalInvoicedExGst.toFixed(2)),
        totalInvoicedGst: Number(totalInvoicedGst.toFixed(2)),
        totalInvoicedIncGst: Number(totalInvoicedIncGst.toFixed(2)),
        totalCustomerPaidExGst: Number(totalCustomerPaidExGst.toFixed(2)),
        totalCustomerPaidIncGst: Number(totalCustomerPaidIncGst.toFixed(2)),
        totalReceivablesIncGst: Number(totalReceivablesIncGst.toFixed(2)),
        totalBillsRaisedExGst: Number(totalBillsRaisedExGst.toFixed(2)),
        totalBillsRaisedGst: Number(totalBillsRaisedGst.toFixed(2)),
        totalBillsRaisedIncGst: Number(totalBillsRaisedIncGst.toFixed(2)),
        totalBillsPaidExGst: Number(totalBillsPaidExGst.toFixed(2)),
        totalBillsPaidIncGst: Number(totalBillsPaidIncGst.toFixed(2)),
        totalBillsPayableIncGst: Number(totalBillsPayableIncGst.toFixed(2)),
        totalFranchisorRetainedExGst: Number(totalFranchisorRetainedExGst.toFixed(2)),
        realizedFranchisorRetainedExGst: Number(realizedFranchisorRetainedExGst.toFixed(2)),
      },
      accountBalances: balancesList,
      monthlyTrend,
      franchiseeSummaries,
      historicalSeries,
      leagueRows,
      commissionSummary,
      totalMatchingBills,
      isCapped,
      bills: sanitizedBills,
      journalEntries: filteredJournalEntries.slice(0, 300),
    });
  } catch (err: any) {
    console.error('[GET /api/accounting/overview] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load accounting overview' },
      { status: 500 }
    );
  }
}

