import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  syncFranchiseeBillAndLedgerForInvoice,
  invalidateAccountingOverviewCache,
} from '@/lib/accounting-server';
import { notifyInvoicePaymentWatchers } from '@/lib/debt-management-server';
import { computeInvoiceDiff, logInvoiceActivity } from '@/lib/invoice-activity-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

/**
 * GET /api/accounting/payments?invoiceId=... or ?billId=...&includeInvoice=true
 * Fetches the linked FranchiseeBill (and optionally the full Customer Invoice + Company details).
 */
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const rawInvoiceId = String(searchParams.get('invoiceId') || '').trim().replace(/^#/, '');
    const rawBillId = String(searchParams.get('billId') || '').trim();
    const rawCompanyId = String(searchParams.get('companyId') || '').trim();
    const includeInvoice = searchParams.get('includeInvoice') === 'true';

    const targetBillId = rawBillId || (rawInvoiceId ? `BILL-${rawInvoiceId}` : '');
    if (!targetBillId) {
      return NextResponse.json(
        { success: false, error: 'invoiceId or billId is required' },
        { status: 400 }
      );
    }

    const billSnap = await db.collection('franchisee_bills').doc(targetBillId).get();
    let billData: Record<string, any> | null = billSnap.exists
      ? { id: billSnap.id, ...billSnap.data() }
      : null;

    if (!includeInvoice && billData) {
      return NextResponse.json({
        success: true,
        bill: billData,
      });
    }

    // Locate the parent customer invoice if includeInvoice=true or if bill is not yet in franchisee_bills
    const lookupInvoiceId =
      rawInvoiceId ||
      String(billData?.linkedInvoiceId || targetBillId.replace(/^BILL-/i, '')).trim();
    const lookupCompanyId =
      rawCompanyId && rawCompanyId !== 'any'
        ? rawCompanyId
        : String(billData?.linkedCompanyId || billData?.customerId || '').trim();

    let invSnap: FirebaseFirestore.DocumentSnapshot | null = null;
    let companyDocRef: FirebaseFirestore.DocumentReference | null = null;

    const findInvoiceInCompanyRef = async (
      compRef: FirebaseFirestore.DocumentReference
    ): Promise<FirebaseFirestore.DocumentSnapshot | null> => {
      try {
        const directSnap = await compRef.collection('invoices').doc(lookupInvoiceId).get();
        if (directSnap.exists) return directSnap;

        // Fetch all invoices under this single company (no field index required)
        const allInvsSnap = await compRef.collection('invoices').get();
        const matched = allInvsSnap.docs.find((d) => {
          const data = d.data() || {};
          return [d.id, data.invoiceDocumentID, data.documentId, data.invoiceInternalID].some(
            (c) => c != null && String(c).replace(/^#/, '').trim() === lookupInvoiceId
          );
        });
        return matched || null;
      } catch {
        return null;
      }
    };

    if (lookupCompanyId && lookupInvoiceId) {
      const compRef = db.collection('companies').doc(lookupCompanyId);
      const foundDirect = await findInvoiceInCompanyRef(compRef);
      if (foundDirect) {
        invSnap = foundDirect;
        companyDocRef = compRef;
      } else {
        // If lookupCompanyId was a NetSuite internalid / customerEntityId, resolve the companies doc first
        try {
          let qComp = await db
            .collection('companies')
            .where('internalid', '==', lookupCompanyId)
            .limit(1)
            .get();
          if (qComp.empty && !isNaN(Number(lookupCompanyId))) {
            qComp = await db
              .collection('companies')
              .where('internalid', '==', Number(lookupCompanyId))
              .limit(1)
              .get();
          }
          if (qComp.empty) {
            qComp = await db
              .collection('companies')
              .where('customerEntityId', '==', lookupCompanyId)
              .limit(1)
              .get();
          }
          if (!qComp.empty) {
            const altCompRef = qComp.docs[0].ref;
            const foundAlt = await findInvoiceInCompanyRef(altCompRef);
            if (foundAlt) {
              invSnap = foundAlt;
              companyDocRef = altCompRef;
            } else {
              companyDocRef = altCompRef;
            }
          }
        } catch {}
      }
    }

    if (!invSnap && lookupInvoiceId) {
      try {
        const cgSnap = await db.collectionGroup('invoices').limit(500).get();
        const found = cgSnap.docs.find((d) => {
          if (d.ref.path.startsWith('leads/')) return false;
          const data = d.data() || {};
          const candidates = [
            d.id,
            data.invoiceDocumentID,
            data.documentId,
            data.invoiceInternalID,
          ];
          return candidates.some(
            (c) => c != null && String(c).replace(/^#/, '').trim() === lookupInvoiceId
          );
        });
        if (found) {
          invSnap = found;
          companyDocRef = found.ref.parent?.parent || null;
        }
      } catch {}
    }

    let companyData: Record<string, any> = {};
    let resolvedCompanyId = lookupCompanyId;
    if (companyDocRef) {
      resolvedCompanyId = companyDocRef.id;
      const compSnap = await companyDocRef.get().catch(() => null);
      if (compSnap && compSnap.exists) {
        companyData = compSnap.data() || {};
      }
    } else if (lookupCompanyId) {
      const compSnap = await db
        .collection('companies')
        .doc(lookupCompanyId)
        .get()
        .catch(() => null);
      if (compSnap && compSnap.exists) {
        companyData = compSnap.data() || {};
      }
    }

    if (invSnap && invSnap.exists) {
      const rawInvData: Record<string, any> = { id: invSnap.id, ...invSnap.data() };
      if (
        !billData ||
        (Number(billData.customerInvoiceSubtotalExGst || 0) > 0 &&
          Number(billData.billSubtotalExGst || 0) === 0 &&
          (!Array.isArray(billData.lines) || billData.lines.length === 0))
      ) {
        const syncRes = await syncFranchiseeBillAndLedgerForInvoice(db, {
          invoiceId: lookupInvoiceId,
          invoiceData: {
            ...rawInvData,
            companyId: resolvedCompanyId,
          },
          companyDocRef,
        });
        billData = syncRes.bill;
      }

      // If historical NetSuite invoice had empty items[], populate items from synthesized bill.lines for clean InvoiceDetailsDialog display
      const existingItems = Array.isArray(rawInvData.items) ? rawInvData.items : [];
      const fallbackItems =
        existingItems.length > 0
          ? existingItems
          : Array.isArray(billData?.lines)
            ? billData.lines.map((l: any) => ({
                itemId: l.itemId || '',
                itemCode: l.itemCode || '',
                itemName: l.itemName || 'Service',
                service: l.itemName || 'Service',
                qty: l.qty || 1,
                rate: l.customerUnitRate || l.customerLineTotalExGst || 0,
                totalAmount: l.customerLineTotalExGst || 0,
                gstApplicable: l.gstApplicable || 'Yes',
                itemDetails: l.itemDetails || '',
              }))
            : [];

      const compAddr =
        rawInvData.billingAddress ||
        rawInvData.companyAddress ||
        companyData.billingAddress ||
        companyData.address ||
        companyData.customerAddress ||
        {};

      const invoicePayload = {
        ...rawInvData,
        id: rawInvData.id || lookupInvoiceId,
        invoiceDocumentID: rawInvData.invoiceDocumentID || lookupInvoiceId,
        companyId: resolvedCompanyId,
        companyName:
          companyData.companyName ||
          rawInvData.companyName ||
          billData?.customerName ||
          'Customer',
        invoiceStatus: billData?.status === 'Paid' ? 'Paid' : rawInvData.invoiceStatus || 'Open',
        subtotalExGst:
          rawInvData.subtotalExGst ?? billData?.customerInvoiceSubtotalExGst ?? undefined,
        gstTotal: rawInvData.gstTotal ?? billData?.customerInvoiceGstTotal ?? undefined,
        totalIncGst: rawInvData.totalIncGst ?? billData?.customerInvoiceTotalIncGst ?? undefined,
        invoiceTotal: String(
          rawInvData.invoiceTotal ?? billData?.customerInvoiceTotalIncGst ?? '0.00'
        ),
        items: fallbackItems,
      };

      return NextResponse.json({
        success: true,
        bill: billData,
        invoice: invoicePayload,
        company: {
          companyId: resolvedCompanyId,
          companyName:
            companyData.companyName ||
            rawInvData.companyName ||
            billData?.customerName ||
            'Customer',
          companyAbn:
            companyData.abn ||
            companyData.custentity_abn ||
            rawInvData.companyAbn ||
            rawInvData.abn ||
            '',
          maapBankAcctNo:
            companyData.maapBankAcctNo ||
            companyData.maap_bank_acct_no ||
            companyData.maapBankAccountNo ||
            rawInvData.maapBankAcctNo ||
            '',
          companyAddress: compAddr,
          franchiseeName:
            companyData.franchisee ||
            companyData.franchiseeName ||
            billData?.franchiseeName ||
            '',
        },
      });
    }

    // Fallback: synthesize an Invoice view directly from billData if raw invoice doc wasn't found
    if (billData) {
      const synthesizedInvoice = {
        id: billData.linkedInvoiceId,
        invoiceDocumentID: billData.linkedInvoiceDocumentId || billData.linkedInvoiceId,
        invoiceDate: billData.billDate,
        dueDate: billData.dueDate || undefined,
        periodStartDate: billData.periodStartDate || undefined,
        periodEndDate: billData.periodEndDate || undefined,
        invoiceStatus: billData.status === 'Paid' ? 'Paid' : 'Open',
        invoiceType: 'Service',
        subtotalExGst: billData.customerInvoiceSubtotalExGst,
        gstTotal: billData.customerInvoiceGstTotal,
        totalIncGst: billData.customerInvoiceTotalIncGst,
        invoiceTotal: String(billData.customerInvoiceTotalIncGst || 0),
        companyId: billData.linkedCompanyId || billData.customerId,
        companyName: billData.customerName,
        franchiseeName: billData.franchiseeName,
        items: (billData.lines || []).map((l: any) => ({
          itemId: l.itemId || '',
          itemCode: l.itemCode || '',
          itemName: l.itemName || 'Service',
          service: l.itemName || 'Service',
          qty: l.qty || 1,
          rate: l.customerUnitRate || l.customerLineTotalExGst || 0,
          totalAmount: l.customerLineTotalExGst || 0,
          gstApplicable: l.gstApplicable || 'Yes',
          itemDetails: l.itemDetails || '',
        })),
      };

      return NextResponse.json({
        success: true,
        bill: billData,
        invoice: synthesizedInvoice,
        company: {
          companyId: billData.linkedCompanyId || billData.customerId || '',
          companyName: billData.customerName || 'Customer',
          companyAbn: companyData.abn || companyData.custentity_abn || '',
          maapBankAcctNo:
            companyData.maapBankAcctNo ||
            companyData.maap_bank_acct_no ||
            companyData.maapBankAccountNo ||
            '',
          companyAddress:
            companyData.billingAddress ||
            companyData.address ||
            companyData.customerAddress ||
            {},
          franchiseeName: billData.franchiseeName || '',
        },
      });
    }

    return NextResponse.json(
      { success: false, error: 'Linked franchisee bill not found' },
      { status: 404 }
    );
  } catch (err: any) {
    console.error('[GET /api/accounting/payments] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to fetch linked bill' },
      { status: 500 }
    );
  }
}

/**
 * POST /api/accounting/payments
 * Records customer payment on the main invoice and automatically pays the linked Franchisee Commission Bill.
 * Also supports reverting to 'Open' if needed.
 */
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      invoiceId,
      billId,
      companyId,
      action = 'mark_paid', // 'mark_paid' | 'mark_unpaid'
      paymentReference,
      paymentDate,
      paymentNotes,
      recordedBy,
    } = body || {};

    const cleanInvoiceId = String(
      invoiceId || (billId ? String(billId).replace(/^BILL-/i, '') : '')
    )
      .trim()
      .replace(/^#/, '');

    if (!cleanInvoiceId) {
      return NextResponse.json(
        { success: false, error: 'Missing required field: invoiceId' },
        { status: 400 }
      );
    }

    const isMarkingPaid = action !== 'mark_unpaid';
    const newInvoiceStatus = isMarkingPaid ? 'Paid' : 'Open';
    const nowIso = new Date().toISOString();
    const effectivePaidAt = isMarkingPaid ? paymentDate || nowIso : null;
    const effectivePaymentRef = isMarkingPaid
      ? paymentReference || `PAY-${cleanInvoiceId}-${Date.now().toString().slice(-4)}`
      : null;

    // 1. Locate the Customer Invoice in Firestore
    let resolvedCompanyId = String(companyId || '').trim();
    let companyDocRef: FirebaseFirestore.DocumentReference | null = null;
    let invoiceDocRef: FirebaseFirestore.DocumentReference | null = null;
    let existingInvoiceData: Record<string, any> = {};

    // Also check if we have the bill in franchisee_bills to know linkedCompanyId
    const billDocRef = db.collection('franchisee_bills').doc(`BILL-${cleanInvoiceId}`);
    const billSnap = await billDocRef.get();
    const existingBillData = billSnap.exists ? billSnap.data() || {} : {};

    if (!resolvedCompanyId && existingBillData.linkedCompanyId) {
      resolvedCompanyId = String(existingBillData.linkedCompanyId).trim();
    }

    if (resolvedCompanyId && resolvedCompanyId !== 'any') {
      companyDocRef = db.collection('companies').doc(resolvedCompanyId);
      const directInv = await companyDocRef.collection('invoices').doc(cleanInvoiceId).get();
      if (directInv.exists) {
        invoiceDocRef = directInv.ref;
        existingInvoiceData = directInv.data() || {};
      } else {
        const allInvs = await companyDocRef.collection('invoices').get();
        const matched = allInvs.docs.find((d) => {
          const data = d.data() || {};
          return [d.id, data.invoiceDocumentID, data.documentId, data.invoiceInternalID].some(
            (c) => c != null && String(c).replace(/^#/, '').trim() === cleanInvoiceId
          );
        });
        if (matched) {
          invoiceDocRef = matched.ref;
          existingInvoiceData = matched.data() || {};
        }
      }
    }

    if (!invoiceDocRef) {
      try {
        const cgSnap = await db.collectionGroup('invoices').limit(400).get();
        for (const d of cgSnap.docs) {
          if (d.ref.path.startsWith('leads/')) continue;
          const data = d.data() || {};
          const matches = [d.id, data.invoiceDocumentID, data.documentId, data.invoiceInternalID].some(
            (c) => c != null && String(c).replace(/^#/, '').trim() === cleanInvoiceId
          );
          if (matches) {
            invoiceDocRef = d.ref;
            existingInvoiceData = data;
            companyDocRef = d.ref.parent?.parent || null;
            resolvedCompanyId = companyDocRef?.id || resolvedCompanyId;
            break;
          }
        }
      } catch {}
    }

    const invoiceUpdatePatch: Record<string, any> = {
      invoiceStatus: newInvoiceStatus,
      status: newInvoiceStatus,
      paidAt: effectivePaidAt,
      paymentReference: effectivePaymentRef,
      paymentNotes: isMarkingPaid ? paymentNotes || null : null,
      updatedAt: nowIso,
    };

    if (invoiceDocRef) {
      await invoiceDocRef.set(invoiceUpdatePatch, { merge: true });
      const paymentDiffs = computeInvoiceDiff(existingInvoiceData, {
        ...existingInvoiceData,
        ...invoiceUpdatePatch,
      });
      await logInvoiceActivity(db, {
        companyId: resolvedCompanyId || existingInvoiceData.companyId || existingBillData.linkedCompanyId,
        invoiceId: invoiceDocRef.id,
        type: 'Payment',
        source: req.headers.get('x-api-key') ? 'api' : 'app_ui',
        notes: isMarkingPaid
          ? `Marked invoice Paid${effectivePaymentRef ? ` (Ref: ${effectivePaymentRef})` : ''}.`
          : 'Reverted invoice payment status to Open.',
        changes: paymentDiffs,
        author: recordedBy || 'Finance Team',
      });
    }

    // Mirror status update in leads collection if present
    if (resolvedCompanyId && invoiceDocRef) {
      try {
        const mirrorRef = db
          .collection('leads')
          .doc(resolvedCompanyId)
          .collection('invoices')
          .doc(invoiceDocRef.id);
        const mirrorSnap = await mirrorRef.get();
        if (mirrorSnap.exists) {
          await mirrorRef.set(invoiceUpdatePatch, { merge: true });
        }
      } catch {}
    }

    // 2. Synchronize Linked Franchisee Bill & General Ledger Journal Entries
    const mergedInvoiceData = {
      ...existingInvoiceData,
      id: invoiceDocRef?.id || cleanInvoiceId,
      invoiceDocumentID: existingInvoiceData.invoiceDocumentID || cleanInvoiceId,
      companyId: resolvedCompanyId || existingInvoiceData.companyId || existingBillData.linkedCompanyId,
      customerId: existingInvoiceData.customerId || existingBillData.customerId,
      customerName:
        existingInvoiceData.companyName ||
        existingInvoiceData.customerName ||
        existingBillData.customerName,
      franchiseeId: existingInvoiceData.franchiseeId || existingBillData.franchiseeId,
      franchiseeName: existingInvoiceData.franchiseeName || existingBillData.franchiseeName,
      ...invoiceUpdatePatch,
    };

    const syncResult = await syncFranchiseeBillAndLedgerForInvoice(db, {
      invoiceId: cleanInvoiceId,
      invoiceData: mergedInvoiceData,
      companyDocRef,
    });

    invalidateAccountingOverviewCache();

    // 3. Log activity entry on the company
    if (companyDocRef) {
      try {
        const linkedBillNote = syncResult.bill
          ? ` Linked Franchisee Bill #${syncResult.bill.billNumber} ($${syncResult.bill.billTotalIncGst.toFixed(2)} inc GST to ${syncResult.bill.franchiseeName}) automatically paid.`
          : '';
        const revertedBillNote = syncResult.bill
          ? ` and linked Franchisee Bill #${syncResult.bill.billNumber}`
          : '';
        const invoiceTotalInc = Number(
          existingInvoiceData.invoiceTotal ||
            existingInvoiceData.totalIncGst ||
            syncResult.bill?.customerInvoiceTotalIncGst ||
            0
        );
        await companyDocRef.collection('activity').add({
          type: 'Update',
          notes: isMarkingPaid
            ? `Customer Invoice #${cleanInvoiceId} marked as PAID ($${invoiceTotalInc.toFixed(2)} inc GST).${linkedBillNote}`
            : `Customer Invoice #${cleanInvoiceId}${revertedBillNote} reverted to Open / Awaiting Customer Payment.`,
          author: recordedBy || 'Finance Team',
          date: nowIso,
          isAutomated: false,
          source: 'accounting_payment_cascade',
        });
      } catch {}
    }

    // 4. Notify debt collectors / watchers who tagged this invoice for paid alerts
    if (isMarkingPaid) {
      try {
        await notifyInvoicePaymentWatchers(db, {
          invoiceId: cleanInvoiceId,
          invoiceDocumentID: existingInvoiceData.invoiceDocumentID || cleanInvoiceId,
          companyId: resolvedCompanyId || existingInvoiceData.companyId || '',
          companyName:
            existingInvoiceData.companyName ||
            existingInvoiceData.customerName ||
            existingBillData.customerName ||
            'Customer',
          amountPaid: Number(
            existingInvoiceData.invoiceTotal ||
            existingInvoiceData.totalIncGst ||
            syncResult.bill?.customerInvoiceTotalIncGst ||
            0
          ),
          paymentDate: effectivePaidAt,
          paymentReference: effectivePaymentRef,
          recordedBy: recordedBy || 'Finance Team',
        });
      } catch (notifyErr) {
        console.warn('[POST /api/accounting/payments] Watcher notification warning:', notifyErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: isMarkingPaid
        ? syncResult.bill
          ? `Customer Invoice #${cleanInvoiceId} marked Paid and linked Franchisee Bill #${syncResult.bill.billNumber} ($${syncResult.bill.billSubtotalExGst.toFixed(2)} ex GST) automatically paid.`
          : `Customer Invoice #${cleanInvoiceId} marked Paid (no franchisee bill applicable).`
        : syncResult.bill
          ? `Invoice #${cleanInvoiceId} and Bill #${syncResult.bill.billNumber} reverted to Open.`
          : `Invoice #${cleanInvoiceId} reverted to Open.`,
      invoiceStatus: newInvoiceStatus,
      bill: syncResult.bill,
      accrualJournalEntry: syncResult.accrualJournalEntry,
      paymentJournalEntry: syncResult.paymentJournalEntry,
    });
  } catch (err: any) {
    console.error('[POST /api/accounting/payments] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to process payment cascade' },
      { status: 500 }
    );
  }
}

