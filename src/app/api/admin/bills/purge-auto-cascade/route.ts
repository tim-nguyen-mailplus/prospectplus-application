import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  invalidateAccountingOverviewCache,
  resolveFranchiseeData,
} from '@/lib/accounting-server';
import {
  FranchiseeBill,
  isCompanyOwnedFranchisee,
} from '@/lib/accounting-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const INVOICE_PURGE_PATCH = {
  linkedBillId: FieldValue.delete(),
  linkedBillNumber: FieldValue.delete(),
  linkedBillStatus: FieldValue.delete(),
  billStatus: FieldValue.delete(),
  linkedBillSubtotalExGst: FieldValue.delete(),
  linkedBillGstTotal: FieldValue.delete(),
  linkedBillTotalIncGst: FieldValue.delete(),
  franchisorRetainedExGst: FieldValue.delete(),
  franchisorEffectiveMarginPercent: FieldValue.delete(),
  franchiseeCommissionRateSnapshot: FieldValue.delete(),
  arAccountCode: FieldValue.delete(),
  apAccountCode: FieldValue.delete(),
  lastAccountingSyncAt: FieldValue.delete(),
};

/**
 * Validates whether the requestor has authorization to run the bill purge operation.
 */
async function isAuthorizedRequest(req: NextRequest, requestorUid?: string): Promise<boolean> {
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const providedKey = apiKeyHeader || apiKeyQuery;
  const validKey = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (validKey && providedKey && providedKey === validKey) {
    return true;
  }

  if (!requestorUid) return false;
  if (SUPER_ADMIN_UIDS.includes(requestorUid)) return true;

  try {
    const userDoc = await db.collection('users').doc(requestorUid).get();
    if (!userDoc.exists) return false;

    const uData = userDoc.data() || {};
    if (uData.isSuperAdmin === true || uData.superAdmin === true) return true;

    const role = String(uData.role || uData.activeRole || uData.defaultRole || '').trim().toLowerCase();
    const assignedRoles = Array.isArray(uData.assignedRoles)
      ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
      : [];

    const allowedRoles = ['admin', 'superadmin', 'super_admin', 'super admin', 'finance', 'debt management', 'finance manager'];
    return allowedRoles.includes(role) || assignedRoles.some((r) => allowedRoles.includes(r));
  } catch (error) {
    console.error('[Purge Auto-Cascade] Authorization verification error:', error);
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const { requestorUid, dryRun = true, batchLimit = 5000 } = body;

    const authorized = await isAuthorizedRequest(req, requestorUid);
    if (!authorized) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Admin or Finance role required to purge automated-cascade bills.' },
        { status: 403 }
      );
    }

    // 1. Fetch all bills currently in `franchisee_bills` and franchisees for company-owned check
    const [billsSnap, franSnap] = await Promise.all([
      db.collection('franchisee_bills').get(),
      db.collection('franchisees').get().catch(() => null),
    ]);
    const allBillDocs = billsSnap.docs;
    const franchiseesList = franSnap
      ? franSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      : [];

    const keepCsvBills: Array<{ id: string; billNumber: string; franchiseeName?: string }> = [];
    const keepAppBills: Array<{ id: string; billNumber: string; franchiseeName?: string }> = [];
    const purgeBills: Array<{
      id: string;
      billNumber: string;
      linkedInvoiceId?: string;
      linkedCompanyId?: string;
      linkedInvoiceDocId?: string;
      franchiseeName?: string;
    }> = [];

    // Separate definitely-kept bills from candidates for purge
    const ambiguousBills: FirebaseFirestore.QueryDocumentSnapshot[] = [];

    for (const doc of allBillDocs) {
      const data = doc.data() as Partial<FranchiseeBill>;
      const isCsv =
        data.source === 'csv_bulk_import' ||
        data.source === 'csv_import' ||
        (data as any).importedFromCsv === true;

      const isApp =
        data.source === 'prospectplus_app' ||
        (data as any).appCreated === true;

      const matchedFran = await resolveFranchiseeData(
        db,
        data.franchiseeId,
        data.franchiseeName,
        franchiseesList
      );
      const isCompanyOwned =
        (data as any).isCompanyOwned === true ||
        isCompanyOwnedFranchisee(matchedFran, data.franchiseeName);

      if (isCsv) {
        keepCsvBills.push({
          id: doc.id,
          billNumber: data.billNumber || doc.id,
          franchiseeName: data.franchiseeName,
        });
      } else if (isCompanyOwned) {
        purgeBills.push({
          id: doc.id,
          billNumber: data.billNumber || doc.id,
          linkedInvoiceId: data.linkedInvoiceId,
          linkedCompanyId: data.linkedCompanyId,
          linkedInvoiceDocId: (data as any).linkedInvoiceDocId,
          franchiseeName: data.franchiseeName,
        });
      } else if (isApp) {
        keepAppBills.push({
          id: doc.id,
          billNumber: data.billNumber || doc.id,
          franchiseeName: data.franchiseeName,
        });
      } else if (data.source === 'legacy_cascade') {
        purgeBills.push({
          id: doc.id,
          billNumber: data.billNumber || doc.id,
          linkedInvoiceId: data.linkedInvoiceId,
          linkedCompanyId: data.linkedCompanyId,
          linkedInvoiceDocId: (data as any).linkedInvoiceDocId,
          franchiseeName: data.franchiseeName,
        });
      } else {
        // Source is not explicitly tagged. Check parent invoice to verify if it was created in ProspectPlus
        ambiguousBills.push(doc);
      }
    }

    // Resolve ambiguous bills by checking if parent customer invoice has `createdByUser`
    if (ambiguousBills.length > 0) {
      // Collect parent invoice document references
      const lookups: Array<{
        billDoc: FirebaseFirestore.QueryDocumentSnapshot;
        ref: FirebaseFirestore.DocumentReference;
      }> = [];

      for (const bDoc of ambiguousBills) {
        const bData = bDoc.data() as Partial<FranchiseeBill>;
        const compId = bData.linkedCompanyId || bData.customerId;
        const invId = (bData as any).linkedInvoiceDocId || bData.linkedInvoiceId;
        if (compId && invId) {
          const invRef = db.collection('companies').doc(String(compId)).collection('invoices').doc(String(invId));
          lookups.push({ billDoc: bDoc, ref: invRef });
        } else {
          // No parent link found -> mark for purge
          purgeBills.push({
            id: bDoc.id,
            billNumber: bData.billNumber || bDoc.id,
            linkedInvoiceId: bData.linkedInvoiceId,
            franchiseeName: bData.franchiseeName,
          });
        }
      }

      for (let i = 0; i < lookups.length; i += 100) {
        const chunk = lookups.slice(i, i + 100);
        const snaps = await db.getAll(...chunk.map((c) => c.ref));

        for (let j = 0; j < chunk.length; j++) {
          const { billDoc } = chunk[j];
          const bData = billDoc.data() as Partial<FranchiseeBill>;
          const invSnap = snaps[j];

          let isAppCreated = false;
          if (invSnap && invSnap.exists) {
            const invData = invSnap.data() || {};
            if (
              invData.createdByUser ||
              invData.createdBy ||
              invData.source === 'prospectplus_app' ||
              invData.appCreated === true
            ) {
              isAppCreated = true;
            }
          }

          if (isAppCreated) {
            keepAppBills.push({
              id: billDoc.id,
              billNumber: bData.billNumber || billDoc.id,
              franchiseeName: bData.franchiseeName,
            });
            // Update source on this bill document in live mode
            if (!dryRun) {
              await billDoc.ref.update({ source: 'prospectplus_app' }).catch(() => null);
            }
          } else {
            purgeBills.push({
              id: billDoc.id,
              billNumber: bData.billNumber || billDoc.id,
              linkedInvoiceId: bData.linkedInvoiceId,
              linkedCompanyId: bData.linkedCompanyId,
              linkedInvoiceDocId: (bData as any).linkedInvoiceDocId,
              franchiseeName: bData.franchiseeName,
            });
          }
        }
      }
    }

    // Limit purge slice if requested
    const targetPurgeSlice = purgeBills.slice(0, batchLimit);

    if (!dryRun && targetPurgeSlice.length > 0) {
      let batch = db.batch();
      let batchOps = 0;

      for (const bill of targetPurgeSlice) {
        // 1. Delete bill from `franchisee_bills`
        batch.delete(db.collection('franchisee_bills').doc(bill.id));
        batchOps++;

        // 2. Delete linked journal entries
        if (bill.linkedInvoiceId) {
          batch.delete(db.collection('gl_journal_entries').doc(`JE-INV-${bill.linkedInvoiceId}`));
          batchOps++;
          batch.delete(db.collection('gl_journal_entries').doc(`JE-PAY-${bill.linkedInvoiceId}`));
          batchOps++;
        }

        // 3. Clear linkedBill fields on the parent customer invoice document
        if (bill.linkedCompanyId) {
          try {
            const compInvoicesRef = db.collection('companies').doc(bill.linkedCompanyId).collection('invoices');
            const targetIds = [bill.linkedInvoiceDocId, bill.linkedInvoiceId, `INV${bill.linkedInvoiceId}`].filter(Boolean);
            let matchedInvRef: FirebaseFirestore.DocumentReference | null = null;

            for (const tid of targetIds) {
              const snap = await compInvoicesRef.doc(tid!).get();
              if (snap.exists) {
                matchedInvRef = snap.ref;
                break;
              }
            }

            if (!matchedInvRef) {
              const qSnap = await compInvoicesRef.where('linkedBillId', '==', bill.id).limit(1).get();
              if (!qSnap.empty) {
                matchedInvRef = qSnap.docs[0].ref;
              }
            }

            if (matchedInvRef) {
              batch.update(matchedInvRef, INVOICE_PURGE_PATCH);
              batchOps++;
            }
          } catch (invErr) {
            console.warn(`[Purge] Could not unlink parent invoice for bill ${bill.id}:`, invErr);
          }
        }

        if (batchOps >= 380) {
          await batch.commit();
          batch = db.batch();
          batchOps = 0;
        }
      }

      if (batchOps > 0) {
        await batch.commit();
      }

      // Bust the overview cache so the updated view takes effect immediately
      invalidateAccountingOverviewCache();
    }

    return NextResponse.json({
      success: true,
      dryRun: Boolean(dryRun),
      totalExamined: allBillDocs.length,
      totalKeptCsv: keepCsvBills.length,
      totalKeptApp: keepAppBills.length,
      totalPurged: targetPurgeSlice.length,
      message: dryRun
        ? `[Dry Run] Found ${targetPurgeSlice.length} automated-cascade bills ready to be purged. ${keepCsvBills.length} CSV bills and ${keepAppBills.length} ProspectPlus App bills will be retained.`
        : `Successfully purged ${targetPurgeSlice.length} automated-cascade bills and associated GL journal entries. ${keepCsvBills.length} CSV bills and ${keepAppBills.length} ProspectPlus App bills retained.`,
      samplePurged: targetPurgeSlice.slice(0, 10).map((b) => b.billNumber || b.id),
      sampleKeptCsv: keepCsvBills.slice(0, 10).map((b) => b.billNumber || b.id),
      sampleKeptApp: keepAppBills.slice(0, 10).map((b) => b.billNumber || b.id),
    });
  } catch (err: any) {
    console.error('[POST /api/admin/bills/purge-auto-cascade] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to execute purge operation' },
      { status: 500 }
    );
  }
}

