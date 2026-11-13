import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  rebuildAllFranchiseeBillsFromInvoices,
  invalidateAccountingOverviewCache,
} from '@/lib/accounting-server';
import { FranchiseeBill } from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  try {
    const billsSnap = await db.collection('franchisee_bills').get().catch(() => null);
    const existingBillsMap = new Map<string, Partial<FranchiseeBill>>();
    if (billsSnap) {
      billsSnap.docs.forEach((d) => existingBillsMap.set(d.id, d.data() as Partial<FranchiseeBill>));
    }

    const { bills, syncedBillsCount, paidBillsCount, awaitingBillsCount } =
      await rebuildAllFranchiseeBillsFromInvoices(db, {
        existingBillsMap,
        limitCount: 2500,
      });

    invalidateAccountingOverviewCache();

    const byFranchisee: Record<
      string,
      {
        count: number;
        totalBillExGst: number;
        totalInvoiceExGst: number;
        sampleBills: Array<{
          billNumber: string;
          linkedInvoiceNumber: string;
          customerName: string;
          invoiceDate: string;
          billSubtotalExGst: number;
          status: string;
        }>;
      }
    > = {};

    for (const b of bills) {
      const key = b.franchiseeName || b.franchiseeId || 'Unknown';
      if (!byFranchisee[key]) {
        byFranchisee[key] = {
          count: 0,
          totalBillExGst: 0,
          totalInvoiceExGst: 0,
          sampleBills: [],
        };
      }
      byFranchisee[key].count += 1;
      byFranchisee[key].totalBillExGst = Number(
        (byFranchisee[key].totalBillExGst + (b.billSubtotalExGst || 0)).toFixed(2)
      );
      byFranchisee[key].totalInvoiceExGst = Number(
        (byFranchisee[key].totalInvoiceExGst + (b.customerInvoiceSubtotalExGst || 0)).toFixed(2)
      );
      if (byFranchisee[key].sampleBills.length < 15) {
        byFranchisee[key].sampleBills.push({
          billNumber: b.billNumber,
          linkedInvoiceNumber: b.linkedInvoiceDocumentId || b.linkedInvoiceId,
          customerName: b.customerName,
          invoiceDate: b.billDate,
          billSubtotalExGst: b.billSubtotalExGst,
          status: b.status,
        });
      }
    }

    return NextResponse.json({
      success: true,
      message: `Synchronized ${syncedBillsCount} Customer Invoices with Linked Franchisee Bills and GL Journal Entries (${paidBillsCount} Paid, ${awaitingBillsCount} Awaiting Customer Payment).`,
      syncedBillsCount,
      paidBillsCount,
      awaitingBillsCount,
      byFranchisee,
    });
  } catch (err: any) {
    console.error('[POST /api/accounting/backfill] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to synchronize franchisee bills' },
      { status: 500 }
    );
  }
}
