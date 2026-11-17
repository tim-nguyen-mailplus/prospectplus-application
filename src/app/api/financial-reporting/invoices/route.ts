import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  computeFinancialReport,
  formatMonthLabel,
  type FilterOptions,
  type InvoiceLedgerRow,
} from '@/lib/financial-reporting-helper';
import {
  loadFinancialReportData,
  getOffsetMonth,
} from '@/lib/financial-reporting-server';
import {
  canAccessAccountingAndFinance,
  getActiveFranchiseeForUser,
  hasFranchiseeCustomerInvoicingAccess,
  isFranchiseeRole,
} from '@/lib/lead-permissions';
import type { UserProfile } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function getRollingMonths(anchorMonth: string, count = 12): string[] {
  const months: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    months.push(getOffsetMonth(anchorMonth, -i));
  }
  return months;
}

const csvEsc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const numericCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawMonthsParam =
      searchParams.getAll('months').length > 0
        ? searchParams.getAll('months').join(',')
        : searchParams.getAll('month').length > 1
          ? searchParams.getAll('month').join(',')
          : (searchParams.get('month') || 'all').trim();
    const month = rawMonthsParam || 'all';
    const parsedMonths = Array.from(
      new Set(
        month
          .split(',')
          .map((m) => m.trim())
          .filter((m) => /^\d{4}-\d{2}$/.test(m))
      )
    ).sort();
    const startDate = (searchParams.get('startDate') || '').trim();
    const endDate = (searchParams.get('endDate') || '').trim();
    const rawState =
      searchParams.getAll('state').length > 1
        ? searchParams.getAll('state')
        : (searchParams.get('state') || searchParams.get('states') || 'all').trim();
    const rawFranchisee =
      searchParams.getAll('franchiseeId').length > 1
        ? searchParams.getAll('franchiseeId')
        : (
            searchParams.get('franchiseeId') ||
            searchParams.get('franchisees') ||
            searchParams.get('franchisee') ||
            'all'
          ).trim();
    const readMultiParam = (key: string, fallback = 'all'): string | string[] => {
      const all = searchParams.getAll(key).map((v) => v.trim()).filter(Boolean);
      if (all.length > 1) return all;
      if (all.length === 1) return all[0];
      return fallback;
    };
    const invoiceType = readMultiParam('invoiceType');
    const status = readMultiParam('status');
    const partnerChannel = readMultiParam('partnerChannel');
    const customerId = readMultiParam('customerId');
    const companyStatus = readMultiParam('companyStatus');
    const scheduledCancellation = readMultiParam('scheduledCancellation');
    const fuelSurchargeMode: 'with_fuel' | 'without_fuel' =
      searchParams.get('fuel') === 'without_fuel' ? 'without_fuel' : 'with_fuel';
    const uid = (searchParams.get('uid') || '').trim();

    let effectiveState: string | string[] = rawState;
    let effectiveFranchisee: string | string[] = rawFranchisee;

    if (uid) {
      const userSnap = await db.collection('users').doc(uid).get().catch(() => null);
      if (userSnap && userSnap.exists) {
        const uData = userSnap.data() || {};
        const userProfile: Partial<UserProfile> = { uid, ...uData };
        const isFinance = canAccessAccountingAndFinance(userProfile, false, uid);
        const roleLower = String(
          userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
        )
          .toLowerCase()
          .trim();
        const isFranchisee =
          isFranchiseeRole(userProfile) ||
          roleLower === 'franchisee' ||
          Boolean(userProfile.franchiseeId || (userProfile as any).franchiseeInternalId);

        if (isFranchisee && !isFinance) {
          if (!hasFranchiseeCustomerInvoicingAccess(userProfile)) {
            return NextResponse.json(
              {
                success: false,
                error: 'Financial Reporting is not enabled for this franchisee.',
              },
              { status: 403 }
            );
          }

          const authorizedValues: string[] = [];
          const pushVal = (v: unknown) => {
            const s = String(v || '').trim();
            if (s) authorizedValues.push(s);
          };

          const activeFran = getActiveFranchiseeForUser(userProfile);
          pushVal(activeFran.id);
          pushVal(activeFran.name);
          pushVal(userProfile.franchiseeId);
          pushVal((userProfile as any).franchiseeInternalId);
          pushVal(userProfile.franchisee);
          if (Array.isArray(userProfile.linkedFranchisees)) {
            for (const item of userProfile.linkedFranchisees as any[]) {
              if (typeof item === 'string') {
                pushVal(item);
              } else if (item && typeof item === 'object') {
                pushVal(item.franchiseeId || item.franchiseeInternalId);
                pushVal(item.franchiseeName || item.name);
              }
            }
          }

          const authorizedSet = new Set(authorizedValues.map((v) => v.toLowerCase()));
          if (authorizedSet.size === 0) {
            return NextResponse.json(
              {
                success: false,
                error: 'No franchisee territory is linked to this account.',
              },
              { status: 403 }
            );
          }

          const requestedTokens = (Array.isArray(rawFranchisee)
            ? rawFranchisee
            : rawFranchisee.split(',')
          )
            .map((t) => t.trim())
            .filter((t) => t && t.toLowerCase() !== 'all');

          const validRequested = requestedTokens.filter((t) =>
            authorizedSet.has(t.toLowerCase())
          );

          const activeDefaults = [activeFran.id, activeFran.name]
            .map((v) => String(v || '').trim())
            .filter(Boolean);

          effectiveFranchisee =
            validRequested.length > 0
              ? validRequested
              : activeDefaults.length > 0
                ? Array.from(new Set(activeDefaults))
                : Array.from(new Set(authorizedValues));
          effectiveState = 'all';
        }
      }
    }

    const hasCustomRange = Boolean(
      (startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)) ||
        (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate))
    );
    const anchorMonth = hasCustomRange
      ? (endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? endDate.slice(0, 7)
          : startDate.slice(0, 7))
      : parsedMonths.length > 0
        ? parsedMonths[parsedMonths.length - 1]
        : new Date().toISOString().slice(0, 7);
    const rolling12Months = getRollingMonths(anchorMonth, 12);
    const targetMonthsSet = new Set<string>();

    if (parsedMonths.length === 0 && !hasCustomRange) {
      for (const rm of rolling12Months) {
        targetMonthsSet.add(rm);
      }
    } else {
      for (const pm of parsedMonths) {
        targetMonthsSet.add(pm);
      }
    }

    if (hasCustomRange) {
      const rangeStartMonth =
        startDate && /^\d{4}-\d{2}-\d{2}$/.test(startDate)
          ? startDate.slice(0, 7)
          : anchorMonth;
      const rangeEndMonth =
        endDate && /^\d{4}-\d{2}-\d{2}$/.test(endDate)
          ? endDate.slice(0, 7)
          : anchorMonth;
      let cursor = rangeStartMonth;
      let guard = 0;
      while (cursor <= rangeEndMonth && guard < 36) {
        targetMonthsSet.add(cursor);
        cursor = getOffsetMonth(cursor, 1);
        guard++;
      }
    }

    const filters: FilterOptions = {
      month,
      months: parsedMonths.length > 0 ? parsedMonths : undefined,
      startDate: startDate || undefined,
      endDate: endDate || undefined,
      state: effectiveState,
      franchiseeId: effectiveFranchisee,
      customerId,
      invoiceType,
      status,
      partnerChannel,
      companyStatus,
      scheduledCancellation,
      comparisonMode: 'none',
      fuelSurchargeMode,
      trendMonths: rolling12Months,
      includeInvoices: true,
    };

    // Hits warm in-memory cache with 0 extra Firestore reads when overview has loaded
    const { lookups, rawBills, rawInvoices } = await loadFinancialReportData(
      db,
      Array.from(targetMonthsSet),
      false
    );

    const report = computeFinancialReport(
      rawInvoices,
      rawBills,
      lookups.franchiseeStateMap,
      filters
    );

    // Search & sort
    const search = (searchParams.get('search') || '').trim().toLowerCase();
    const sortField = (searchParams.get('sortField') || 'invoiceDate').trim() as keyof InvoiceLedgerRow;
    const sortAsc = searchParams.get('sortAsc') === '1';

    let rows: InvoiceLedgerRow[] = report.invoicesLedger || [];
    if (search) {
      rows = rows.filter(
        (inv) =>
          inv.id.toLowerCase().includes(search) ||
          inv.documentId.toLowerCase().includes(search) ||
          inv.customerName.toLowerCase().includes(search) ||
          inv.franchiseeName.toLowerCase().includes(search) ||
          inv.state.toLowerCase().includes(search) ||
          inv.invoiceType.toLowerCase().includes(search) ||
          inv.status.toLowerCase().includes(search) ||
          inv.invoiceDate.toLowerCase().includes(search) ||
          inv.lineItems.some(
            (li) =>
              li.itemName.toLowerCase().includes(search) ||
              li.category.toLowerCase().includes(search)
          )
      );
    }

    if (!(sortField === 'invoiceDate' && !sortAsc)) {
      rows = [...rows].sort((a, b) => {
        if (sortField === 'invoiceDate') {
          const aDate = a.invoiceDate || '';
          const bDate = b.invoiceDate || '';
          const cmp = aDate === bDate ? 0 : aDate < bDate ? -1 : 1;
          return sortAsc ? cmp : -cmp;
        }
        if (
          sortField === 'id' ||
          sortField === 'documentId' ||
          sortField === 'customerName' ||
          sortField === 'state' ||
          sortField === 'franchiseeName' ||
          sortField === 'invoiceType' ||
          sortField === 'status'
        ) {
          const aStr = String(a[sortField] || '');
          const bStr = String(b[sortField] || '');
          const cmp =
            sortField === 'documentId' || sortField === 'id'
              ? numericCollator.compare(aStr, bStr)
              : aStr === bStr
                ? 0
                : aStr.toLowerCase() < bStr.toLowerCase()
                  ? -1
                  : 1;
          return sortAsc ? cmp : -cmp;
        }
        const aNum = Number((a as any)[sortField] || 0);
        const bNum = Number((b as any)[sortField] || 0);
        return sortAsc ? aNum - bNum : bNum - aNum;
      });
    }

    // Server-side CSV exports for large datasets (handles 73k+ rows safely)
    const exportType = (searchParams.get('export') || '').trim();
    if (exportType === 'invoices' || exportType === 'lineItems') {
      const periodStr = formatMonthLabel(report.selectedMonth || 'all');
      const lines: string[] = [];
      if (exportType === 'invoices') {
        lines.push(`MailPlus Invoice-Level Ledger - Period: ${periodStr}`);
        lines.push(`Exported: ${new Date().toLocaleString('en-AU')} | Total Invoices: ${rows.length}`);
        lines.push('');
        lines.push(
          'Invoice ID,Document ID,Invoice Date,Customer,State,Servicing Franchisee,Type,Status,Line Items Count,Subtotal (Ex GST),GST,Total (Inc GST),Commission (Ex GST),Retained Margin (Ex GST),Margin %'
        );
        for (const inv of rows) {
          lines.push(
            [
              csvEsc(inv.id),
              csvEsc(inv.documentId),
              csvEsc(inv.invoiceDate),
              csvEsc(inv.customerName),
              csvEsc(inv.state),
              csvEsc(inv.franchiseeName),
              csvEsc(inv.invoiceType),
              csvEsc(inv.status),
              inv.lineItemsCount,
              inv.subtotalExGst.toFixed(2),
              inv.gstAmount.toFixed(2),
              inv.totalIncGst.toFixed(2),
              inv.commissionExGst.toFixed(2),
              inv.retainedExGst.toFixed(2),
              `${inv.marginPercent}%`,
            ].join(',')
          );
        }
        if (rows.length > 0) {
          const invTotals = rows.reduce(
            (acc, inv) => {
              acc.lineItemsCount += inv.lineItemsCount;
              acc.subtotalExGst += inv.subtotalExGst;
              acc.gstAmount += inv.gstAmount;
              acc.totalIncGst += inv.totalIncGst;
              acc.commissionExGst += inv.commissionExGst;
              acc.retainedExGst += inv.retainedExGst;
              return acc;
            },
            {
              lineItemsCount: 0,
              subtotalExGst: 0,
              gstAmount: 0,
              totalIncGst: 0,
              commissionExGst: 0,
              retainedExGst: 0,
            }
          );
          const totalMarginPct =
            invTotals.subtotalExGst > 0
              ? Math.round((invTotals.retainedExGst / invTotals.subtotalExGst) * 1000) / 10
              : 0;
          lines.push(
            [
              csvEsc(`TOTAL (${rows.length} Invoices)`),
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              invTotals.lineItemsCount,
              invTotals.subtotalExGst.toFixed(2),
              invTotals.gstAmount.toFixed(2),
              invTotals.totalIncGst.toFixed(2),
              invTotals.commissionExGst.toFixed(2),
              invTotals.retainedExGst.toFixed(2),
              `${totalMarginPct}%`,
            ].join(',')
          );
        }
      } else {
        lines.push(`MailPlus Invoice Line Items Export - Period: ${periodStr}`);
        lines.push(`Exported: ${new Date().toLocaleString('en-AU')} | Invoices: ${rows.length}`);
        lines.push('');
        lines.push(
          'Invoice ID,Document ID,Invoice Date,Customer,State,Servicing Franchisee,Invoice Type,Status,Item / Service,Item Code,Category,Qty,Unit Rate (Ex GST),Line Total (Ex GST),Commission (Ex GST),Retained Margin (Ex GST)'
        );
        let totalQty = 0;
        let totalLineExGst = 0;
        let totalLineCommExGst = 0;
        let totalLineRetainedExGst = 0;
        let lineCount = 0;
        for (const inv of rows) {
          for (const li of inv.lineItems) {
            lineCount += 1;
            totalQty += li.qty;
            totalLineExGst += li.lineTotalExGst;
            totalLineCommExGst += li.commissionTotalExGst;
            totalLineRetainedExGst += li.retainedExGst;
            lines.push(
              [
                csvEsc(inv.id),
                csvEsc(inv.documentId),
                csvEsc(inv.invoiceDate),
                csvEsc(inv.customerName),
                csvEsc(inv.state),
                csvEsc(inv.franchiseeName),
                csvEsc(inv.invoiceType),
                csvEsc(inv.status),
                csvEsc(li.itemName),
                csvEsc(li.itemCode || ''),
                csvEsc(li.category),
                li.qty,
                li.unitRateExGst.toFixed(2),
                li.lineTotalExGst.toFixed(2),
                li.commissionTotalExGst.toFixed(2),
                li.retainedExGst.toFixed(2),
              ].join(',')
            );
          }
        }
        if (lineCount > 0) {
          lines.push(
            [
              csvEsc(`TOTAL (${lineCount} Line Items)`),
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              '',
              totalQty,
              '',
              totalLineExGst.toFixed(2),
              totalLineCommExGst.toFixed(2),
              totalLineRetainedExGst.toFixed(2),
            ].join(',')
          );
        }
      }
      const filename =
        exportType === 'invoices'
          ? `mailplus-invoices-ledger-${report.selectedMonth || 'all'}.csv`
          : `mailplus-invoice-line-items-${report.selectedMonth || 'all'}.csv`;

      return new NextResponse(lines.join('\n'), {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    const totals = rows.reduce(
      (acc, inv) => {
        acc.subtotalExGst += inv.subtotalExGst;
        acc.gstAmount += inv.gstAmount;
        acc.totalIncGst += inv.totalIncGst;
        acc.commissionExGst += inv.commissionExGst;
        acc.retainedExGst += inv.retainedExGst;
        acc.lineItemsCount += inv.lineItemsCount;
        return acc;
      },
      {
        subtotalExGst: 0,
        gstAmount: 0,
        totalIncGst: 0,
        commissionExGst: 0,
        retainedExGst: 0,
        lineItemsCount: 0,
      }
    );
    const round2 = (n: number) => Math.round(n * 100) / 100;

    const page = Math.max(1, Number(searchParams.get('page') || 1));
    const pageSizeRaw = Number(searchParams.get('pageSize') || 25);
    const pageSize = pageSizeRaw >= 999999 ? rows.length || 1 : Math.max(1, Math.min(1000, pageSizeRaw));
    const totalCount = rows.length;
    const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
    const safePage = Math.min(page, totalPages);
    const start = (safePage - 1) * pageSize;
    const paginated = pageSizeRaw >= 999999 ? rows : rows.slice(start, start + pageSize);

    return NextResponse.json(
      {
        success: true,
        totalCount,
        page: safePage,
        pageSize: pageSizeRaw,
        totalPages,
        totals: {
          subtotalExGst: round2(totals.subtotalExGst),
          gstAmount: round2(totals.gstAmount),
          totalIncGst: round2(totals.totalIncGst),
          commissionExGst: round2(totals.commissionExGst),
          retainedExGst: round2(totals.retainedExGst),
          lineItemsCount: totals.lineItemsCount,
        },
        invoices: paginated,
      },
      {
        status: 200,
        headers: { 'Cache-Control': 'no-store' },
      }
    );
  } catch (err: any) {
    console.error('Error in GET /api/financial-reporting/invoices:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to load invoice ledger' },
      { status: 500 }
    );
  }
}
