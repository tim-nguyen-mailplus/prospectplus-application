import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { isSurchargeOrFeeLineItem } from '@/lib/surcharges-fees-types';
import { isNonCustomerLineItem } from '@/lib/non-customer-items-types';

function categorizeService(code: string, name: string): string {
  const c = (code || '').toLowerCase();
  const n = (name || '').toLowerCase();

  // Mail & PO
  if (
    c.includes('ampo') ||
    c.includes('pmpo') ||
    c.includes('amstreet') ||
    n.includes('mail processing') ||
    n.includes('redirection')
  ) {
    return 'Mail & PO';
  }

  // Banking
  if (
    c === 'cb' ||
    c === 'eb' ||
    c.includes('billpay') ||
    c === 'mb'
  ) {
    return 'Banking';
  }

  // Hand to Hand & Delivery
  if (
    c.includes('h2h') ||
    n.includes('goods delivery') ||
    n.includes('on demand')
  ) {
    return 'Hand to Hand & Delivery';
  }

  // Bundled Packages
  if (n.startsWith('package:') || n.startsWith('neopost package:')) {
    return 'Bundled Packages';
  }

  return 'Other';
}

function resolveGstApplicable(gstApplicable: any, taxCode?: any): string | null {
  const taxStr = taxCode !== undefined && taxCode !== null ? String(taxCode).trim().toLowerCase() : '';
  if (taxStr === 'gtfr' || taxStr === 'gstfr') return 'No';

  const gstStr = gstApplicable !== undefined && gstApplicable !== null ? String(gstApplicable).trim() : '';
  const gstLower = gstStr.toLowerCase();
  if (gstLower === 'gtfr' || gstLower === 'gstfr' || gstLower === 'no' || gstLower === 'false' || gstLower === '0' || gstLower === 'n') {
    return 'No';
  }
  if (gstLower === 'yes' || gstLower === 'true' || gstLower === '1' || gstLower === 'y') {
    return 'Yes';
  }
  if (taxStr) return 'Yes';
  return gstStr || null;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { services, requestorUid, importMode: rawImportMode } = body;
    const importMode: 'upsert_match' | 'create_only' | 'replace_all' =
      rawImportMode === 'create_only' || rawImportMode === 'replace_all'
        ? rawImportMode
        : 'upsert_match';

    if (!services || !Array.isArray(services)) {
      return NextResponse.json(
        { success: false, message: "The request payload must contain a 'services' array." },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);

    // Strict Authorization Check: Only Super Admins, Admins, and Finance Managers can upload services
    let isAuthorized = false;

    if (requestorUid && !EXCLUDED_ACCOUNTING_UIDS.includes(requestorUid)) {
      if (SUPER_ADMIN_UIDS.includes(requestorUid)) {
        isAuthorized = true;
      } else {
        const userDoc = await db.collection('users').doc(requestorUid).get();
        if (userDoc.exists) {
          const uData = userDoc.data() || {};
          const emailLower = String(uData.email || '').trim().toLowerCase();
          if (emailLower !== 'aleyna.harnett@mailplus.com.au') {
            const role = String(uData.activeRole || uData.defaultRole || uData.role || '').trim().toLowerCase();
            const assignedRoles = Array.isArray(uData.assignedRoles)
              ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
              : [];

            const allowedRoles = [
              'admin',
              'super_admin',
              'super admin',
              'super user',
              'superadmin',
              'finance manager',
              'finanace manager'
            ];

            if (
              uData.isSuperAdmin === true ||
              allowedRoles.includes(role) ||
              assignedRoles.some((r) => allowedRoles.includes(r))
            ) {
              isAuthorized = true;
            }
          }
        }
      }
    }

    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Super Admins, Admins, and Finance Managers can upload services.' },
        { status: 403 }
      );
    }

    const batchSize = 400;
    const errors: any[] = [];
    const importedIds = new Set<string>();

    const [existingAllSnap, existingSurchargesSnap, existingNonCustSnap] = await Promise.all([
      db.collection('services').get(),
      db.collection('surcharges_and_fees').get(),
      db.collection('non_customer_items').get(),
    ]);
    const existingById = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingByNsId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingByNsName = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingByCode = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

    for (const existingDoc of existingAllSnap.docs) {
      existingById.set(existingDoc.id, existingDoc);
      const ed = existingDoc.data();
      const nsIdKey = String(ed.netsuiteItemId || '').trim();
      const nsNameKey = String(ed.netsuiteItemName || '').trim().toLowerCase();
      const codeKey = String(ed.code || '').trim().toLowerCase();
      if (nsIdKey && !existingByNsId.has(nsIdKey)) existingByNsId.set(nsIdKey, existingDoc);
      if (nsNameKey && !existingByNsName.has(nsNameKey)) existingByNsName.set(nsNameKey, existingDoc);
      if (codeKey && !existingByCode.has(codeKey)) existingByCode.set(codeKey, existingDoc);
    }

    const existingSurchargeByNsId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingSurchargeByName = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const sDoc of existingSurchargesSnap.docs) {
      const sd = sDoc.data();
      const nsIdKey = String(sd.netsuiteItemId || '').trim();
      const nsNameKey = String(sd.netsuiteItemName || sd.name || '').trim().toLowerCase();
      const codeKey = String(sd.code || '').trim().toLowerCase();
      if (nsIdKey && !existingSurchargeByNsId.has(nsIdKey)) existingSurchargeByNsId.set(nsIdKey, sDoc);
      if (nsNameKey && !existingSurchargeByName.has(nsNameKey)) existingSurchargeByName.set(nsNameKey, sDoc);
      if (codeKey && !existingSurchargeByName.has(codeKey)) existingSurchargeByName.set(codeKey, sDoc);
    }

    const existingNonCustByNsId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const existingNonCustByName = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    for (const ncDoc of existingNonCustSnap.docs) {
      const ncd = ncDoc.data();
      const nsIdKey = String(ncd.netsuiteItemId || '').trim();
      const nsNameKey = String(ncd.netsuiteItemName || ncd.name || '').trim().toLowerCase();
      if (nsIdKey && !existingNonCustByNsId.has(nsIdKey)) existingNonCustByNsId.set(nsIdKey, ncDoc);
      if (nsNameKey && !existingNonCustByName.has(nsNameKey)) existingNonCustByName.set(nsNameKey, ncDoc);
    }

    if (importMode === 'replace_all' && !existingAllSnap.empty) {
      const deleteBatches: FirebaseFirestore.WriteBatch[] = [];
      let deleteBatch = db.batch();
      let deleteBatchCount = 0;

      for (const existingDoc of existingAllSnap.docs) {
        deleteBatch.delete(existingDoc.ref);
        deleteBatchCount++;
        if (deleteBatchCount === batchSize) {
          deleteBatches.push(deleteBatch);
          deleteBatch = db.batch();
          deleteBatchCount = 0;
        }
      }
      if (deleteBatchCount > 0) {
        deleteBatches.push(deleteBatch);
      }
      for (const batch of deleteBatches) {
        await batch.commit();
      }
      existingById.clear();
      existingByNsName.clear();
      existingByCode.clear();
    }

    const batches: FirebaseFirestore.WriteBatch[] = [];
    let currentBatch = db.batch();
    let currentBatchCount = 0;

    for (const service of services) {
      const code = String(service.code || service.netsuiteItemName || '').trim();
      const netsuiteItemName = String(service.netsuiteItemName || service.code || '').trim();
      if (!code && !netsuiteItemName) {
        errors.push({ service, error: 'Missing required fields (code or netsuiteItemName)' });
        continue;
      }

      const providedId = service.id !== undefined && service.id !== null ? String(service.id).trim() : '';
      const nsItemIdStr = service.netsuiteItemId ? String(service.netsuiteItemId).trim() : '';
      const isLegacy = providedId ? Boolean(service.isLegacy) : true;

      const partnerCommissionAccount = service.partnerCommissionAccount ?? null;
      const partnerCommissionModel = service.partnerCommissionModel ?? null;
      const partnerCommissionRate = service.partnerCommissionRate !== undefined && service.partnerCommissionRate !== '' ? service.partnerCommissionRate : null;
      const basePrice = service.basePrice !== undefined && service.basePrice !== '' ? (isNaN(Number(service.basePrice)) ? service.basePrice : Number(service.basePrice)) : null;
      const gstApplicable = resolveGstApplicable(service.gstApplicable, service.taxCode);

      if (importMode === 'upsert_match') {
        const matchedNonCust =
          (nsItemIdStr ? existingNonCustByNsId.get(nsItemIdStr) : undefined) ||
          existingNonCustByName.get(netsuiteItemName.toLowerCase()) ||
          existingNonCustByName.get(code.toLowerCase());

        if (matchedNonCust || (!providedId && (isNonCustomerLineItem(netsuiteItemName) || isNonCustomerLineItem(code)))) {
          const ncId = matchedNonCust
            ? matchedNonCust.id
            : netsuiteItemName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || db.collection('non_customer_items').doc().id;
          currentBatch.set(db.collection('non_customer_items').doc(ncId), {
            id: ncId,
            name: netsuiteItemName,
            netsuiteItemName,
            netsuiteItemId: nsItemIdStr || null,
            isActive: true,
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
          importedIds.add(ncId);
          currentBatchCount++;
          if (currentBatchCount === batchSize) {
            batches.push(currentBatch);
            currentBatch = db.batch();
            currentBatchCount = 0;
          }
          continue;
        }

        const matchedSurcharge =
          (nsItemIdStr ? existingSurchargeByNsId.get(nsItemIdStr) : undefined) ||
          existingSurchargeByName.get(netsuiteItemName.toLowerCase()) ||
          existingSurchargeByName.get(code.toLowerCase());

        if (
          matchedSurcharge ||
          (!providedId &&
            isSurchargeOrFeeLineItem({
              id: providedId,
              code,
              name: netsuiteItemName,
              netsuiteItemName,
              netsuiteItemId: nsItemIdStr,
            }))
        ) {
          const sfId = matchedSurcharge
            ? matchedSurcharge.id
            : netsuiteItemName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || db.collection('surcharges_and_fees').doc().id;
          currentBatch.set(db.collection('surcharges_and_fees').doc(sfId), {
            id: sfId,
            name: netsuiteItemName,
            code,
            netsuiteItemName,
            netsuiteItemId: nsItemIdStr || null,
            defaultRate: typeof basePrice === 'number' ? basePrice : null,
            gstApplicable,
            partnerCommissionModel: partnerCommissionModel || 'No Franchisee Commission',
            partnerCommissionRate,
            isAutoCalculated: true,
            isActive: true,
            updatedAt: FieldValue.serverTimestamp(),
          }, { merge: true });
          importedIds.add(sfId);
          currentBatchCount++;
          if (currentBatchCount === batchSize) {
            batches.push(currentBatch);
            currentBatch = db.batch();
            currentBatchCount = 0;
          }
          continue;
        }
      }

      let idStr = '';
      if (importMode === 'create_only') {
        idStr =
          providedId && !existingById.has(providedId) && !importedIds.has(providedId)
            ? providedId
            : db.collection('services').doc().id;
      } else if (importMode === 'replace_all') {
        idStr = providedId && !importedIds.has(providedId) ? providedId : db.collection('services').doc().id;
      } else {
        // upsert_match: match by Internal ID, NetSuite Item ID, NetSuite Item Name, or code
        const matchedDoc =
          (providedId ? existingById.get(providedId) : undefined) ||
          (nsItemIdStr ? existingByNsId.get(nsItemIdStr) : undefined) ||
          existingByNsName.get(netsuiteItemName.toLowerCase()) ||
          existingByCode.get(code.toLowerCase());

        idStr = matchedDoc ? matchedDoc.id : providedId || db.collection('services').doc().id;
      }

      importedIds.add(idStr);

      const docRef = db.collection('services').doc(idStr);
      const category = service.category || categorizeService(code, netsuiteItemName);

      currentBatch.set(docRef, {
        id: idStr,
        code,
        netsuiteItemName,
        netsuiteItemId: nsItemIdStr || null,
        category,
        partnerCommissionAccount,
        partnerCommissionModel,
        partnerCommissionRate,
        basePrice,
        gstApplicable,
        isLegacy,
        isActive: true,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: importMode === 'upsert_match' });

      currentBatchCount++;

      if (currentBatchCount === batchSize) {
        batches.push(currentBatch);
        currentBatch = db.batch();
        currentBatchCount = 0;
      }
    }

    if (currentBatchCount > 0) {
      batches.push(currentBatch);
    }

    for (const batch of batches) {
      await batch.commit();
    }

    return NextResponse.json({
      success: true,
      message: `Successfully processed ${importedIds.size} services.`,
      errors,
    });
  } catch (error: any) {
    console.error('Error in bulk import services API:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to import services' },
      { status: 500 }
    );
  }
}
