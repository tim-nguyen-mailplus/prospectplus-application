import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { GroupedBillImportPayload, cleanInvoiceNumber } from '@/lib/bill-import-helper';
import { invalidateAccountingOverviewCache } from '@/lib/accounting-server';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const db = getFirestore(adminApp);

/**
 * Validates whether the requestor has authorization to import franchisee bills.
 */
async function isAuthorizedRequest(req: NextRequest, requestorUid?: string): Promise<boolean> {
  // 1. API Key Check
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const providedKey = apiKeyHeader || apiKeyQuery;
  const validKey = process.env.PROSPECTPLUS_API_KEY || process.env.NETSUITE_API_KEY;

  if (validKey && providedKey && providedKey === validKey) {
    return true;
  }

  // 2. Requestor UID Check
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

    const allowedRoles = [
      'admin',
      'superadmin',
      'super_admin',
      'super admin',
      'super user',
      'finance',
      'finance manager',
      'operations manager',
      'operations',
      'sales manager'
    ];

    return allowedRoles.includes(role) || assignedRoles.some((r) => allowedRoles.includes(r));
  } catch (error) {
    console.error('[Bills Bulk Import] Failed to verify user authorization:', error);
    return false;
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { bills, requestorUid } = body;

    if (!bills || !Array.isArray(bills)) {
      return NextResponse.json(
        { success: false, message: "The request payload must contain a 'bills' array." },
        { status: 400 }
      );
    }

    const authorized = await isAuthorizedRequest(req, requestorUid);
    if (!authorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Admin or Finance role required to import bills.' },
        { status: 403 }
      );
    }

    if (bills.length === 0) {
      return NextResponse.json({
        success: true,
        totalProcessed: 0,
        totalImported: 0,
        totalUpdated: 0,
        totalLinked: 0,
        unmatchedInvoices: []
      });
    }

    // 1. Collect unique Customer Internal IDs and batch verify existence in `companies`
    const uniqueCustomerIds = Array.from(
      new Set(
        bills
          .map((b: GroupedBillImportPayload) => String(b.customerInternalId || '').trim())
          .filter(Boolean)
      )
    );

    // Preload franchisees list for resolving franchisee IDs by territory name
    const franchiseesSnap = await db.collection('franchisees').get().catch(() => null);
    const franList: any[] = franchiseesSnap
      ? franchiseesSnap.docs.map((d) => ({ id: d.id, ...d.data() }))
      : [];

    const companyResolveMap = new Map<string, { exists: boolean; docId: string; data: any }>();

    // Batch check direct document ID in chunks of 100
    for (let i = 0; i < uniqueCustomerIds.length; i += 100) {
      const chunk = uniqueCustomerIds.slice(i, i + 100);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs);

      for (let j = 0; j < snaps.length; j++) {
        const snap = snaps[j];
        const custId = chunk[j];
        if (snap.exists) {
          companyResolveMap.set(custId, {
            exists: true,
            docId: snap.id,
            data: snap.data() || {}
          });
        }
      }
    }

    // Fallback: Check internalid / internalId on `companies`
    for (const custId of uniqueCustomerIds) {
      if (!companyResolveMap.has(custId)) {
        try {
          let querySnap = await db
            .collection('companies')
            .where('internalid', '==', custId)
            .limit(1)
            .get();

          if (querySnap.empty && !isNaN(Number(custId))) {
            querySnap = await db
              .collection('companies')
              .where('internalid', '==', Number(custId))
              .limit(1)
              .get();
          }

          if (querySnap.empty) {
            querySnap = await db
              .collection('companies')
              .where('internalId', '==', custId)
              .limit(1)
              .get();
          }

          if (!querySnap.empty) {
            const foundDoc = querySnap.docs[0];
            companyResolveMap.set(custId, {
              exists: true,
              docId: foundDoc.id,
              data: foundDoc.data() || {}
            });
          }
        } catch {
          // ignore lookup error
        }
      }
    }

    // 2. Multi-tier resolution of parent customer invoices
    interface ResolvedBillMatch {
      bill: GroupedBillImportPayload;
      cleanInvoiceId: string;
      invoiceDocRef: FirebaseFirestore.DocumentReference;
      companyDocId: string;
      companyData: any;
      invoiceData: any;
    }

    const resolvedBills: ResolvedBillMatch[] = [];
    const unmatchedInvoices: Array<{
      billDocumentNumber: string;
      invoiceDocumentNumber: string;
      franchiseeName: string;
      reason: string;
    }> = [];

    // Tier 1: Direct lookup under known companies
    const pendingDirectLookups: Array<{
      bill: GroupedBillImportPayload;
      cleanInvoiceId: string;
      companyDocId: string;
      companyData: any;
      candidateRefs: FirebaseFirestore.DocumentReference[];
    }> = [];

    const unresolvedBills: GroupedBillImportPayload[] = [];

    for (const bill of bills as GroupedBillImportPayload[]) {
      const rawInvDocNum = String(bill.invoiceDocumentNumber || bill.invoiceInternalId || '').trim();
      const invDocNum = cleanInvoiceNumber(rawInvDocNum);
      const billDocNum = String(bill.billDocumentNumber || '').trim();

      if (!invDocNum) {
        unmatchedInvoices.push({
          billDocumentNumber: billDocNum,
          invoiceDocumentNumber: 'EMPTY',
          franchiseeName: bill.franchiseeName,
          reason: 'Missing Invoice Document Number in bill record'
        });
        continue;
      }

      const cleanInvId = invDocNum.replace(/^INV/i, '');
      const custId = String(bill.customerInternalId || '').trim();
      const compInfo = custId ? companyResolveMap.get(custId) : null;

      if (compInfo && compInfo.exists) {
        // Build candidate refs to check under this company
        const candidateIds = Array.from(
          new Set([
            invDocNum,
            cleanInvId,
            `INV${cleanInvId}`,
            rawInvDocNum,
            bill.invoiceInternalId ? String(bill.invoiceInternalId).trim() : ''
          ])
        ).filter(Boolean);

        const candidateRefs = candidateIds.map((cid) =>
          db.collection('companies').doc(compInfo.docId).collection('invoices').doc(cid)
        );

        pendingDirectLookups.push({
          bill,
          cleanInvoiceId: cleanInvId || invDocNum,
          companyDocId: compInfo.docId,
          companyData: compInfo.data,
          candidateRefs
        });
      } else {
        unresolvedBills.push(bill);
      }
    }

    // Execute direct lookups in batches
    if (pendingDirectLookups.length > 0) {
      const allDirectRefs = pendingDirectLookups.flatMap((p) => p.candidateRefs);
      const directSnapsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();

      for (let i = 0; i < allDirectRefs.length; i += 100) {
        const chunk = allDirectRefs.slice(i, i + 100);
        const snaps = await db.getAll(...chunk);
        for (const snap of snaps) {
          if (snap.exists) {
            directSnapsMap.set(snap.ref.path, snap);
          }
        }
      }

      for (const item of pendingDirectLookups) {
        let matchedSnap: FirebaseFirestore.DocumentSnapshot | null = null;
        for (const ref of item.candidateRefs) {
          const s = directSnapsMap.get(ref.path);
          if (s) {
            matchedSnap = s;
            break;
          }
        }

        if (matchedSnap) {
          resolvedBills.push({
            bill: item.bill,
            cleanInvoiceId: item.cleanInvoiceId,
            invoiceDocRef: matchedSnap.ref,
            companyDocId: item.companyDocId,
            companyData: item.companyData,
            invoiceData: matchedSnap.data() || {}
          });
        } else {
          // Fall back to collectionGroup search
          unresolvedBills.push(item.bill);
        }
      }
    }

    // Tier 2: Query collectionGroup('invoices') for unresolved bills
    if (unresolvedBills.length > 0) {
      // In-batch lookup cache for duplicate invoice references across bills
      const invoiceGroupCache = new Map<
        string,
        {
          found: boolean;
          invDoc?: FirebaseFirestore.QueryDocumentSnapshot;
          compDocId?: string;
          compData?: any;
        }
      >();

      for (const bill of unresolvedBills) {
        const rawInvDocNum = String(bill.invoiceDocumentNumber || bill.invoiceInternalId || '').trim();
        const invDocNum = cleanInvoiceNumber(rawInvDocNum);
        const cleanInvId = invDocNum.replace(/^INV/i, '');
        const billDocNum = String(bill.billDocumentNumber || '').trim();

        // Check in-batch cache first to eliminate duplicate Firestore queries
        const cacheKey = invDocNum || rawInvDocNum;
        if (cacheKey && invoiceGroupCache.has(cacheKey)) {
          const cached = invoiceGroupCache.get(cacheKey)!;
          if (cached.found && cached.invDoc) {
            resolvedBills.push({
              bill,
              cleanInvoiceId: cleanInvId || cached.invDoc.id,
              invoiceDocRef: cached.invDoc.ref,
              companyDocId: cached.compDocId || '',
              companyData: cached.compData || {},
              invoiceData: cached.invDoc.data() || {}
            });
          } else {
            unmatchedInvoices.push({
              billDocumentNumber: billDocNum,
              invoiceDocumentNumber: invDocNum,
              franchiseeName: bill.franchiseeName,
              reason: `Parent customer invoice '${invDocNum}' not found in database`
            });
          }
          continue;
        }

        try {
          // 1. Try querying by documentNumber across cleaned variants
          let qSnap = await db
            .collectionGroup('invoices')
            .where('documentNumber', '==', invDocNum)
            .limit(1)
            .get();

          if (qSnap.empty && rawInvDocNum !== invDocNum) {
            qSnap = await db
              .collectionGroup('invoices')
              .where('documentNumber', '==', rawInvDocNum)
              .limit(1)
              .get();
          }

          if (qSnap.empty && cleanInvId !== invDocNum) {
            qSnap = await db
              .collectionGroup('invoices')
              .where('documentNumber', '==', `INV${cleanInvId}`)
              .limit(1)
              .get();
          }

          if (qSnap.empty) {
            qSnap = await db
              .collectionGroup('invoices')
              .where('invoiceDocumentID', '==', invDocNum)
              .limit(1)
              .get();
          }

          if (qSnap.empty && bill.invoiceInternalId) {
            qSnap = await db
              .collectionGroup('invoices')
              .where('invoiceInternalId', '==', String(bill.invoiceInternalId).trim())
              .limit(1)
              .get();
          }

          if (!qSnap.empty) {
            const invDoc = qSnap.docs[0];
            const invData = invDoc.data() || {};
            // Extract companyDocId from path: companies/{companyDocId}/invoices/{invoiceId}
            const pathParts = invDoc.ref.path.split('/');
            const compDocId = pathParts[0] === 'companies' && pathParts[1] ? pathParts[1] : '';

            let compData: any = {};
            if (compDocId) {
              const compSnap = await db.collection('companies').doc(compDocId).get();
              if (compSnap.exists) {
                compData = compSnap.data() || {};
              }
            }

            if (cacheKey) {
              invoiceGroupCache.set(cacheKey, { found: true, invDoc, compDocId, compData });
            }

            resolvedBills.push({
              bill,
              cleanInvoiceId: cleanInvId || invDoc.id,
              invoiceDocRef: invDoc.ref,
              companyDocId: compDocId,
              companyData: compData,
              invoiceData: invData
            });
          } else {
            if (cacheKey) {
              invoiceGroupCache.set(cacheKey, { found: false });
            }
            unmatchedInvoices.push({
              billDocumentNumber: billDocNum,
              invoiceDocumentNumber: invDocNum,
              franchiseeName: bill.franchiseeName,
              reason: `Parent customer invoice '${invDocNum}' not found in database`
            });
          }
        } catch (queryErr) {
          unmatchedInvoices.push({
            billDocumentNumber: billDocNum,
            invoiceDocumentNumber: invDocNum,
            franchiseeName: bill.franchiseeName,
            reason: `Error querying invoice '${invDocNum}': ${String(queryErr)}`
          });
        }
      }
    }

    // 3. Pre-fetch existing bills to distinguish between new creations and updates
    const billDocRefsToCheck: FirebaseFirestore.DocumentReference[] = [];
    for (const match of resolvedBills) {
      const primaryRef = db.collection('franchisee_bills').doc(`BILL-${match.cleanInvoiceId}`);
      billDocRefsToCheck.push(primaryRef);
      if (match.bill.billDocumentNumber && match.bill.billDocumentNumber !== `BILL-${match.cleanInvoiceId}`) {
        const altRef = db.collection('franchisee_bills').doc(match.bill.billDocumentNumber);
        billDocRefsToCheck.push(altRef);
      }
    }

    const existingBillsMap = new Map<string, FirebaseFirestore.DocumentSnapshot>();
    for (let i = 0; i < billDocRefsToCheck.length; i += 100) {
      const chunk = billDocRefsToCheck.slice(i, i + 100);
      const snaps = await db.getAll(...chunk);
      for (const snap of snaps) {
        if (snap.exists) {
          existingBillsMap.set(snap.ref.path, snap);
        }
      }
    }

    // 4. Batch write bills to `franchisee_bills` and patch parent customer invoices
    let totalImported = 0;
    let totalUpdated = 0;
    let totalLinked = 0;

    const CHUNK_SIZE = 400;
    let currentBatch = db.batch();
    let currentBatchCount = 0;

    for (const match of resolvedBills) {
      const { bill, cleanInvoiceId, invoiceDocRef, companyDocId, companyData, invoiceData } = match;

      // Deterministic bill ID matching existing accounting system standard
      const billId = `BILL-${cleanInvoiceId}`;
      const billDocRef = db.collection('franchisee_bills').doc(billId);

      const existingPrimarySnap = existingBillsMap.get(billDocRef.path);
      const altDocPath = bill.billDocumentNumber && bill.billDocumentNumber !== billId
        ? db.collection('franchisee_bills').doc(bill.billDocumentNumber).path
        : null;
      const existingAltSnap = altDocPath ? existingBillsMap.get(altDocPath) : null;

      const existingBillSnap = existingPrimarySnap || existingAltSnap;
      const isExisting = Boolean(existingBillSnap && existingBillSnap.exists);
      const existingData = isExisting ? existingBillSnap!.data() || {} : {};

      const billingMonth = bill.billDate
        ? bill.billDate.slice(0, 7)
        : invoiceData.invoiceDate
        ? String(invoiceData.invoiceDate).slice(0, 7)
        : new Date().toISOString().slice(0, 7);

      const franchiseeName =
        bill.franchiseeName ||
        invoiceData.franchisee ||
        invoiceData.franchiseeName ||
        companyData.franchisee ||
        companyData.franchiseeName ||
        '';

      let resolvedFranchiseeId =
        bill.franchiseeId ||
        invoiceData.franchiseeId ||
        invoiceData.franchisee_id ||
        invoiceData.franchiseeInternalId ||
        companyData.franchisee_id ||
        companyData.franchiseeId ||
        companyData.franchiseeInternalId ||
        existingData.franchiseeId ||
        '';

      if (!resolvedFranchiseeId && franchiseeName) {
        const targetName = franchiseeName.trim().toLowerCase();
        const matched = franList.find((f: any) => {
          const fn = String(f.name || f.franchiseeName || '').trim().toLowerCase();
          return fn && (fn === targetName || fn.includes(targetName) || targetName.includes(fn));
        });
        if (matched) {
          resolvedFranchiseeId = matched.internalId || matched.id || franchiseeName;
        } else {
          resolvedFranchiseeId = franchiseeName;
        }
      }

      const customerName =
        bill.companyName ||
        invoiceData.companyName ||
        companyData.companyName ||
        '';

      const customerId =
        bill.customerInternalId ||
        invoiceData.customerInternalId ||
        companyData.internalid ||
        companyDocId;

      const custSubtotalExGst = Number(
        invoiceData.subtotalExGst ||
        invoiceData.subtotal ||
        bill.customerInvoiceSubtotalExGst ||
        bill.subtotalExGst ||
        0
      );
      const billSubtotal = Number(bill.subtotalExGst || 0);
      const franchisorRetained =
        bill.franchisorRetainedExGst !== undefined && bill.franchisorRetainedExGst > 0
          ? bill.franchisorRetainedExGst
          : Math.max(0, Number((custSubtotalExGst - billSubtotal).toFixed(2)));
      const commissionRatePercent =
        custSubtotalExGst > 0
          ? Number(((billSubtotal / custSubtotalExGst) * 100).toFixed(1))
          : 70;

      const billRecord: any = {
        id: billId,
        billNumber: bill.billDocumentNumber || billId,
        billInternalId: bill.billInternalId || existingData.billInternalId || null,
        linkedInvoiceId: cleanInvoiceId,
        linkedInvoiceDocumentId: bill.invoiceDocumentNumber || invoiceData.documentNumber || `INV${cleanInvoiceId}`,
        linkedInvoiceDocId: invoiceDocRef.id,
        linkedCompanyId: companyDocId,
        customerId: String(customerId || ''),
        customerName: String(customerName || ''),
        franchiseeId: String(resolvedFranchiseeId || franchiseeName || ''),
        franchiseeName: String(franchiseeName || resolvedFranchiseeId || ''),
        billingMonth,
        invoiceDate: invoiceData.invoiceDate || bill.billDate || null,
        billDate: bill.billDate || invoiceData.invoiceDate || existingData.billDate || new Date().toISOString().slice(0, 10),
        dueDate: bill.dueDate || existingData.dueDate || null,
        billSubtotalExGst: bill.subtotalExGst,
        customerInvoiceSubtotalExGst: custSubtotalExGst,
        franchisorRetainedExGst: franchisorRetained,
        commissionRatePercent,
        billGstTotal: bill.gstTotal,
        billTotalIncGst: bill.totalIncGst,
        status: bill.billStatus || existingData.status || 'Open',
        source: 'csv_bulk_import',
        importedFromCsv: true,
        createdFromApp: true,
        billSchemaVersion: 5,
        lines:
          Array.isArray(bill.lineItems) && bill.lineItems.length > 0
            ? bill.lineItems
            : Array.isArray(existingData.lines) && existingData.lines.length > 0
            ? existingData.lines
            : [
                {
                  lineNumber: 1,
                  itemCode: 'FRANCHISEE-COMMISSION',
                  itemName: 'Franchisee Commission (CSV Import)',
                  itemDetails: bill.invoiceDocumentNumber ? `Linked to Invoice ${bill.invoiceDocumentNumber}` : '',
                  qty: 1,
                  billUnitRate: Number(bill.subtotalExGst || 0),
                  billLineTotalExGst: Number(bill.subtotalExGst || 0),
                  gstApplicable: Number(bill.gstTotal || 0) > 0 ? 'Yes' : 'No',
                  billLineGstAmount: Number(bill.gstTotal || 0),
                  billLineTotalIncGst: Number(bill.totalIncGst || 0),
                  ruleExplanation: 'Imported via CSV Bill Import',
                },
              ],
        lineItems: bill.lineItems || existingData.lineItems || [],
        updatedAt: FieldValue.serverTimestamp()
      };

      if (isExisting) {
        // Preserve original createdAt and payment fields if previously settled
        billRecord.createdAt = existingData.createdAt || FieldValue.serverTimestamp();
        if (existingData.paidAt) billRecord.paidAt = existingData.paidAt;
        if (existingData.amountPaidExGst !== undefined) billRecord.amountPaidExGst = existingData.amountPaidExGst;
        if (existingData.amountPaidIncGst !== undefined) billRecord.amountPaidIncGst = existingData.amountPaidIncGst;
        if (existingData.paymentReference) billRecord.paymentReference = existingData.paymentReference;
        totalUpdated++;
      } else {
        billRecord.createdAt = FieldValue.serverTimestamp();
        totalImported++;
      }

      currentBatch.set(billDocRef, billRecord, { merge: true });
      currentBatchCount++;

      // Patch parent customer invoice with linked bill details and franchisee info
      const invoicePatch: any = {
        linkedBillId: billId,
        linkedBillNumber: bill.billDocumentNumber || billId,
        linkedBillSubtotalExGst: bill.subtotalExGst,
        linkedBillGstTotal: bill.gstTotal,
        linkedBillTotalIncGst: bill.totalIncGst,
        billStatus: billRecord.status,
        lastUpdatedAt: FieldValue.serverTimestamp()
      };
      if (resolvedFranchiseeId && !invoiceData.franchiseeId) {
        invoicePatch.franchiseeId = resolvedFranchiseeId;
      }
      if (franchiseeName && !invoiceData.franchiseeName) {
        invoicePatch.franchiseeName = franchiseeName;
      }

      currentBatch.set(invoiceDocRef, invoicePatch, { merge: true });
      currentBatchCount++;

      totalLinked++;

      if (currentBatchCount >= CHUNK_SIZE) {
        await currentBatch.commit();
        currentBatch = db.batch();
        currentBatchCount = 0;
      }
    }

    if (currentBatchCount > 0) {
      await currentBatch.commit();
    }

    // Invalidate accounting cache so newly imported CSV bills appear immediately
    invalidateAccountingOverviewCache();

    return NextResponse.json({
      success: true,
      totalProcessed: bills.length,
      totalImported,
      totalUpdated,
      totalLinked,
      unmatchedInvoices
    });
  } catch (error: any) {
    console.error('[Bills Bulk Import] Error processing bulk import:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || 'Internal Server Error while importing bills.'
      },
      { status: 500 }
    );
  }
}

