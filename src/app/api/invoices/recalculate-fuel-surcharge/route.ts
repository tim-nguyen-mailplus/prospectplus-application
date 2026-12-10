import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { canAccessMissingFuelSurcharge } from '@/lib/lead-permissions';
import {
  updateCustomerInvoiceInNetSuite,
  NetSuiteInvoiceLineItem,
  NetSuiteAdminFeeRow,
} from '@/services/netsuite-invoice-proxy';
import {
  calculateFuelSurchargeAmount,
  calculateFuelSurchargeBaseSubtotal,
} from '@/lib/invoice-services-catalog';
import {
  getAllStoredSurchargeRates,
  persistSurchargeRatesToFirestore,
  scrapeMailPlusSurcharges,
} from '@/lib/fuel-surcharge-history-server';
import { formatMonthKeyToLabel } from '@/lib/fuel-surcharge-history';
import { syncFranchiseeBillAndLedgerForInvoice } from '@/lib/accounting-server';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const isFuelSurchargeItem = (item: any): boolean => {
  const id = String(item?.itemId || '').toLowerCase().trim();
  const code = String(item?.itemCode || item?.code || '').toLowerCase().trim();
  const name = String(item?.itemName || item?.service || item?.displayName || '').toLowerCase().trim();
  return (
    id === 'fuel_surcharge' ||
    id.includes('fuel_surcharge') ||
    code === 'fuel_surcharge' ||
    code.includes('fuel_surcharge') ||
    name.includes('fuel surcharge')
  );
};

const isAdminFeeItem = (item: any): boolean => {
  const id = String(item?.itemId || '').toLowerCase().trim();
  const code = String(item?.itemCode || item?.code || '').toLowerCase().trim();
  const name = String(item?.itemName || item?.service || item?.displayName || '').toLowerCase().trim();
  return (
    id === '10909' ||
    code === 'admin fee' ||
    name === 'account administration fee' ||
    name === 'admin fee' ||
    name.includes('administration fee')
  );
};

function parseDateToYearMonth(dStr?: string | null): string {
  if (!dStr) return '';
  const clean = String(dStr).trim();
  if (!clean) return '';
  if (/^\d{4}-\d{2}$/.test(clean)) return clean;
  if (/^\d{4}-\d{2}-\d{2}/.test(clean)) return clean.slice(0, 7);
  if (clean.includes('/')) {
    const parts = clean.split('/');
    if (parts.length === 3) {
      const m = parts[1].padStart(2, '0');
      const y = parts[2].length === 2 ? `20${parts[2]}` : parts[2];
      if (/^\d{4}$/.test(y) && /^\d{2}$/.test(m)) return `${y}-${m}`;
    }
  }
  const parsed = new Date(clean);
  if (!isNaN(parsed.getTime())) {
    return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`;
  }
  return '';
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      companyId,
      invoiceId,
      invoices,
      requestorUid,
      requestorRole,
      requestorName,
      requestorEmail,
    } = body || {};

    // 1. Authorization: Strictly Admins, SuperAdmins, and Finance Managers
    const callerUid = String(requestorUid || req.headers.get('x-user-uid') || '').trim();
    const callerRole = String(requestorRole || req.headers.get('x-user-role') || '').trim();
    const callerEmail = String(requestorEmail || req.headers.get('x-user-email') || '').trim().toLowerCase();

    let uData: any = null;
    if (callerUid) {
      const userDoc = await db.collection('users').doc(callerUid).get().catch(() => null);
      uData = userDoc && userDoc.exists ? userDoc.data() : null;
    }

    const resolvedProfile = uData || {
      role: callerRole as any,
      activeRole: callerRole,
      email: callerEmail,
      uid: callerUid,
    };
    const isSuperAdmin = Boolean(uData?.superAdmin || uData?.isSuperAdmin);

    if (!canAccessMissingFuelSurcharge(resolvedProfile, isSuperAdmin, callerUid)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden: Only Admins, SuperAdmins, and Finance Managers can recalculate Fuel Surcharge.',
        },
        { status: 403 }
      );
    }

    const targets: Array<{ companyId: string; invoiceId: string }> = Array.isArray(invoices)
      ? invoices.filter((x: any) => x?.companyId && x?.invoiceId)
      : companyId && invoiceId
        ? [{ companyId: String(companyId), invoiceId: String(invoiceId) }]
        : [];

    if (targets.length === 0) {
      return NextResponse.json(
        { success: false, error: 'At least one { companyId, invoiceId } target is required.' },
        { status: 400 }
      );
    }

    // 2. Fetch live website surcharge rates once for the request
    const scraped = await scrapeMailPlusSurcharges();
    try {
      await persistSurchargeRatesToFirestore(
        scraped.ratesByLabel,
        scraped.scrapedFromLive ? 'website_scrape' : 'fallback'
      );
    } catch (persistErr) {
      console.warn('[POST /api/invoices/recalculate-fuel-surcharge] Persist warning:', persistErr);
    }

    const storedRates = await getAllStoredSurchargeRates().catch(() => ({} as Record<string, any>));
    const publishedRatesByMonthKey: Record<string, { rate: number; monthLabel: string }> = {};

    for (const [key, rec] of Object.entries(storedRates)) {
      if (rec && typeof rec.rate === 'number' && rec.source !== 'fallback') {
        publishedRatesByMonthKey[key] = {
          rate: rec.rate,
          monthLabel: rec.monthLabel || formatMonthKeyToLabel(key),
        };
      }
    }
    if (scraped.scrapedFromLive) {
      for (const [key, rate] of Object.entries(scraped.ratesByMonthKey)) {
        publishedRatesByMonthKey[key] = {
          rate,
          monthLabel: formatMonthKeyToLabel(key),
        };
      }
    }

    // Load services catalog once for bill sync
    const servicesSnap = await db.collection('services').get();
    const firestoreServices = servicesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));

    const results: Array<{
      companyId: string;
      invoiceId: string;
      success: boolean;
      error?: string;
      oldFuelSurchargePercent?: number;
      newFuelSurchargePercent?: number;
      newFuelSurchargeAmount?: number;
      newInvoiceTotal?: number;
    }> = [];

    for (const target of targets) {
      const compId = String(target.companyId).trim();
      const invId = String(target.invoiceId).trim();

      try {
        const companyDocRef = db.collection('companies').doc(compId);
        const invoiceDocRef = companyDocRef.collection('invoices').doc(invId);
        const invoiceSnap = await invoiceDocRef.get();

        if (!invoiceSnap.exists) {
          results.push({
            companyId: compId,
            invoiceId: invId,
            success: false,
            error: `Invoice ${invId} not found under company ${compId}.`,
          });
          continue;
        }

        const existingData = invoiceSnap.data() || {};
        const billingMonthKey =
          String(existingData.billingMonth || '').trim() ||
          parseDateToYearMonth(existingData.periodStartDate || existingData.invoiceDate);

        if (!billingMonthKey) {
          results.push({
            companyId: compId,
            invoiceId: invId,
            success: false,
            error: 'Could not determine billing month for this invoice.',
          });
          continue;
        }

        const published = publishedRatesByMonthKey[billingMonthKey];
        if (!published) {
          results.push({
            companyId: compId,
            invoiceId: invId,
            success: false,
            error: `Fuel surcharge for ${formatMonthKeyToLabel(billingMonthKey)} is not yet set on the website.`,
          });
          continue;
        }

        const existingItems = Array.isArray(existingData.items) ? existingData.items : [];
        const nonSpecialItems = existingItems.filter(
          (item: any) => item && !isFuelSurchargeItem(item) && !isAdminFeeItem(item)
        );

        if (nonSpecialItems.length === 0) {
          results.push({
            companyId: compId,
            invoiceId: invId,
            success: false,
            error: 'Invoice has no active service line items to recalculate.',
          });
          continue;
        }

        // Build NetSuite lines & adminFeeRows exactly like /api/invoices/update
        const netSuiteLines: NetSuiteInvoiceLineItem[] = nonSpecialItems.map((item: any) => {
          const qtyNum = Number(item.qty ?? 1) || 0;
          const rateNum = Number(item.rate ?? 0) || 0;
          const amountNum =
            item.totalAmount !== undefined
              ? Number(item.totalAmount)
              : Number((qtyNum * rateNum).toFixed(2));
          return {
            qty: String(qtyNum),
            amount: amountNum.toFixed(2),
            itemId: String(item.itemId || '').trim(),
            itemName: String(item.itemName || item.service || '').trim(),
            rate: rateNum.toFixed(2),
            ...(item.itemDetails ? { itemDetails: String(item.itemDetails).trim() } : {}),
          };
        });

        let effectiveAdminFeeRows: NetSuiteAdminFeeRow[] = [];
        if (Array.isArray(existingData.adminFeeRows) && existingData.adminFeeRows.length > 0) {
          effectiveAdminFeeRows = existingData.adminFeeRows.map((r: any) => ({
            qty: String(r.qty ?? '1'),
            rate: typeof r.rate === 'number' ? r.rate.toFixed(2) : String(r.rate || '9.00'),
          }));
        } else {
          const adminItems = existingItems.filter((item: any) => item && isAdminFeeItem(item));
          effectiveAdminFeeRows = adminItems.map((item: any) => ({
            qty: String(item.qty ?? '1'),
            rate: Number(item.rate ?? 9).toFixed(2),
          }));
        }

        const targetNetSuiteInvoiceId = String(
          existingData.invoiceInternalID || existingData.id || invId
        ).trim();

        // Call NetSuite updateCustomerInvoice API (same as /api/invoices/update)
        const netSuiteRes = await updateCustomerInvoiceInNetSuite({
          invoiceId: targetNetSuiteInvoiceId,
          lines: netSuiteLines,
          adminFeeRows: effectiveAdminFeeRows,
        });

        if (!netSuiteRes.success) {
          results.push({
            companyId: compId,
            invoiceId: invId,
            success: false,
            error: netSuiteRes.error || 'NetSuite updateCustomerInvoice API call failed.',
          });
          continue;
        }

        // Recalculate totals using the newly published website FS rate
        const newFuelPercent = published.rate;
        const oldFuelPercent = Number(existingData.fuelSurchargePercent || 0);
        const oldInvoiceTotal = Number(existingData.invoiceTotal || existingData.totalIncGst || 0);

        const linesTotal = nonSpecialItems.reduce((acc: number, item: any) => {
          const amt =
            item.totalAmount !== undefined
              ? Number(item.totalAmount)
              : Number(item.qty ?? 1) * Number(item.rate ?? 0);
          return acc + (isNaN(amt) ? 0 : amt);
        }, 0);

        const adminFeesTotal = effectiveAdminFeeRows.reduce((acc: number, r) => {
          const q = parseFloat(String(r.qty || '1')) || 1;
          const rate = parseFloat(String(r.rate || '9.00')) || 9.0;
          return acc + q * rate;
        }, 0);

        const fuelSurchargeBase = calculateFuelSurchargeBaseSubtotal(
          nonSpecialItems.map((l: any) => ({
            amount:
              l.totalAmount !== undefined
                ? Number(l.totalAmount)
                : Number(l.qty ?? 1) * Number(l.rate ?? 0),
            itemName: l.itemName || l.service || '',
            itemCode: l.itemCode || l.code || '',
          })),
          adminFeesTotal
        );

        const newFuelAmount = calculateFuelSurchargeAmount(
          fuelSurchargeBase,
          newFuelPercent,
          true
        );

        let linesGst = 0;
        nonSpecialItems.forEach((l: any) => {
          const amt =
            l.totalAmount !== undefined
              ? Number(l.totalAmount)
              : Number(l.qty ?? 1) * Number(l.rate ?? 0);
          const isGst =
            l.gstApplicable === 'No' || l.gstApplicable === 'no' || l.gstApplicable === false
              ? false
              : true;
          if (isGst && !isNaN(amt)) {
            linesGst += amt * 0.1;
          }
        });

        const adminFeeGst = adminFeesTotal * 0.1;
        const fuelGst = newFuelAmount * 0.1;
        const gstTotalNumber = Number((linesGst + adminFeeGst + fuelGst).toFixed(2));
        const subtotalExGstNumber = Number(
          (linesTotal + adminFeesTotal + newFuelAmount).toFixed(2)
        );
        const invoiceTotalNumber = Number((subtotalExGstNumber + gstTotalNumber).toFixed(2));

        // Rebuild normalized items with updated Fuel Surcharge line
        const updatedItems = existingItems.filter((item: any) => item && !isFuelSurchargeItem(item));
        if (newFuelAmount > 0) {
          updatedItems.push({
            service: 'Fuel Surcharge',
            itemName: 'Fuel Surcharge',
            itemId: 'fuel_surcharge',
            rate: newFuelAmount,
            qty: 1,
            totalAmount: newFuelAmount,
            itemDetails: `${newFuelPercent.toFixed(2)}% on invoice subtotal`,
            gstApplicable: 'Yes',
            gstAmount: Number((newFuelAmount * 0.1).toFixed(2)),
          });
        }

        const nowIso = new Date().toISOString();
        const updatePayload: Record<string, any> = {
          subtotal: subtotalExGstNumber,
          subtotalExGst: subtotalExGstNumber,
          gstTotal: gstTotalNumber,
          invoiceTotal: invoiceTotalNumber,
          totalIncGst: invoiceTotalNumber,
          items: updatedItems,
          includeFuelSurcharge: true,
          fuelSurchargePercent: newFuelPercent,
          fuelSurchargeAmount: newFuelAmount,
          fuelSurchargeStatus: 'applied',
          fuelSurchargeRateSource: 'website',
          fuelSurchargeSourceMonth: published.monthLabel,
          fuelSurchargeRecalculatedAt: nowIso,
          fuelSurchargeRecalculatedBy: {
            uid: callerUid || null,
            name: requestorName || uData?.displayName || uData?.name || 'Administrator',
            role: callerRole || 'Admin',
          },
          syncedWithNetSuite: true,
          invoiceUpdated: netSuiteRes.invoiceUpdated ?? true,
          ...(netSuiteRes.invoiceTranId
            ? { invoiceDocumentID: String(netSuiteRes.invoiceTranId) }
            : {}),
          updatedAt: nowIso,
        };

        await invoiceDocRef.set(updatePayload, { merge: true });

        // Mirror to leads/{companyId}/invoices/{invoiceId} if present
        try {
          const mirrorRef = db.collection('leads').doc(compId).collection('invoices').doc(invId);
          const mirrorSnap = await mirrorRef.get();
          if (mirrorSnap.exists) {
            await mirrorRef.set(updatePayload, { merge: true });
          }
        } catch {
          // Ignore mirror errors
        }

        await logInvoiceActivity(db, {
          companyId: compId,
          invoiceId: invId,
          type: 'Updated',
          source: 'app_ui',
          notes: `Recalculated Fuel Surcharge for ${published.monthLabel}: ${oldFuelPercent.toFixed(2)}% → ${newFuelPercent.toFixed(2)}%. Total $${oldInvoiceTotal.toFixed(2)} → $${invoiceTotalNumber.toFixed(2)} (synced to NetSuite).`,
          author: requestorName || uData?.displayName || uData?.name || 'Administrator',
          authorEmail: callerEmail || undefined,
          requestorUid: callerUid || undefined,
        });

        try {
          await syncFranchiseeBillAndLedgerForInvoice(db, {
            invoiceId: invId,
            invoiceData: {
              ...existingData,
              ...updatePayload,
              id: invId,
              companyId: compId,
            },
            companyDocRef,
            firestoreServices,
          });
        } catch (billErr) {
          console.warn('[POST /api/invoices/recalculate-fuel-surcharge] Bill sync warning:', billErr);
        }

        results.push({
          companyId: compId,
          invoiceId: invId,
          success: true,
          oldFuelSurchargePercent: oldFuelPercent,
          newFuelSurchargePercent: newFuelPercent,
          newFuelSurchargeAmount: newFuelAmount,
          newInvoiceTotal: invoiceTotalNumber,
        });
      } catch (itemErr: any) {
        results.push({
          companyId: compId,
          invoiceId: invId,
          success: false,
          error: itemErr?.message || 'Unexpected error recalculating invoice.',
        });
      }
    }

    const succeededCount = results.filter((r) => r.success).length;
    const failedCount = results.length - succeededCount;

    if (targets.length === 1 && failedCount === 1) {
      return NextResponse.json(
        {
          success: false,
          error: results[0].error,
          results,
        },
        { status: 400 }
      );
    }

    return NextResponse.json({
      success: failedCount === 0 || succeededCount > 0,
      succeededCount,
      failedCount,
      results,
    });
  } catch (error: any) {
    console.error('[POST /api/invoices/recalculate-fuel-surcharge] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to recalculate fuel surcharge.' },
      { status: 500 }
    );
  }
}
