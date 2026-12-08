import { adminDb } from '@/services/firebase-server';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';
import { recordCustomerFuelSurchargeChange } from '@/lib/fuel-surcharge-history-server';

export interface ApplyCsFuelSurchargeParams {
  leadId: string;
  csRequestId?: string;
  requestType?: 'cancellation' | 'change_of_service';
  newFuelSurchargeRate: number;
  effectiveDate?: string;
  reason?: string;
  actorName: string;
  actorEmail?: string;
}

export interface ApplyCsFuelSurchargeResult {
  success: boolean;
  leadId: string;
  appliedRate: number;
  companiesUpdated: boolean;
  leadsUpdated: boolean;
  invoiceTemplatesUpdated: number;
  historyRecorded: boolean;
  netsuiteSynced: boolean;
}

/**
 * Applies a new fuel surcharge rate agreed during a CS cancellation save or
 * service change request across Firestore (`companies`, `leads`, `invoice_templates`),
 * records customer fuel surcharge history, and syncs the updated rate to NetSuite.
 */
export async function applyCsFuelSurchargeUpdate(
  params: ApplyCsFuelSurchargeParams
): Promise<ApplyCsFuelSurchargeResult> {
  const {
    leadId,
    csRequestId,
    requestType,
    newFuelSurchargeRate,
    effectiveDate,
    reason,
    actorName,
    actorEmail,
  } = params;

  if (!leadId || !leadId.trim()) {
    throw new Error('leadId is required');
  }
  const targetRate = Number(newFuelSurchargeRate);
  if (Number.isNaN(targetRate) || targetRate < 0 || targetRate > 100) {
    throw new Error('newFuelSurchargeRate must be a valid percentage between 0 and 100');
  }

  const nowIso = new Date().toISOString();
  const actor = actorName || actorEmail || 'Customer Success';
  const rateUpdatePayload = {
    serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
    serviceFuelSurchargeValue: targetRate,
    fixedFuelSurcharge: targetRate > 0,
    fuelSurchargeUpdatedAt: nowIso,
    fuelSurchargeUpdatedBy: actor,
  };

  const compRef = adminDb.collection('companies').doc(leadId);
  const leadRef = adminDb.collection('leads').doc(leadId);
  const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

  await Promise.all([
    compSnap.exists ? compRef.update(rateUpdatePayload) : Promise.resolve(),
    leadSnap.exists ? leadRef.update(rateUpdatePayload) : Promise.resolve(),
  ]);

  let historyRecorded = false;
  if (compSnap.exists) {
    const contextLabel =
      requestType === 'change_of_service' ? 'CS service change request' : 'CS cancellation save';
    const historyRes = await recordCustomerFuelSurchargeChange({
      companyId: leadId,
      serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
      serviceFuelSurchargeValue: targetRate,
      fixedFuelSurcharge: targetRate > 0,
      effectiveFrom: effectiveDate || nowIso.slice(0, 10),
      source: 'cs_request',
      reason:
        reason ||
        `${contextLabel}${csRequestId ? ` (${csRequestId})` : ''}`,
      updatedBy: actor,
      forceRecord: true,
    });
    historyRecorded = historyRes.recorded;
  }

  let invoiceTemplatesUpdated = 0;
  const tplSnap = await adminDb
    .collection('invoice_templates')
    .where('companyId', '==', leadId)
    .get();
  for (const tplDoc of tplSnap.docs) {
    await tplDoc.ref.update({
      fuelSurchargePercent: targetRate,
      updatedAt: nowIso,
    });
    invoiceTemplatesUpdated += 1;
  }

  let netsuiteSynced = false;
  const customerRecord = compSnap.exists
    ? compSnap.data()
    : leadSnap.exists
      ? leadSnap.data()
      : undefined;

  if (customerRecord) {
    try {
      await sendCompanyCustomerUpdateToNetSuite({
        internalId: customerRecord.netsuiteId || leadId,
        companyName: customerRecord.companyName || '',
        email: customerRecord.customerServiceEmail || customerRecord.customerEmail || '',
        serviceEmail: customerRecord.customerServiceEmail || '',
        accountsEmail: customerRecord.customerEmail || '',
        phone: customerRecord.customerPhone || '',
        accountsPhone: customerRecord.accountsPhone || '',
        website: customerRecord.websiteUrl || '',
        industry: customerRecord.industryCategory || '',
        franchiseeId: customerRecord.franchisee_id || customerRecord.franchiseeId || '',
        prospectPlusId: leadId,
        abn: customerRecord.abn || '',
        serviceFuelSurcharge: targetRate === 0 ? 'No' : 'Yes',
        serviceFuelSurchargeValue: targetRate,
        userEmail: actorEmail && actorEmail.includes('@') ? actorEmail : undefined,
      });
      netsuiteSynced = true;
    } catch (nsErr) {
      console.warn('[CS Fuel Surcharge] Failed to sync fuel surcharge update to NetSuite 1900:', nsErr);
    }
  }

  return {
    success: true,
    leadId,
    appliedRate: targetRate,
    companiesUpdated: compSnap.exists,
    leadsUpdated: leadSnap.exists,
    invoiceTemplatesUpdated,
    historyRecorded,
    netsuiteSynced,
  };
}
