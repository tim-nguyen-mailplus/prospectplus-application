import { adminApp } from '../src/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  areSameServiceItem,
  resolveServiceCatalogItem,
} from '../src/lib/invoice-services-catalog';

const db = getFirestore(adminApp);

async function fetchMonthInvoices(yr: string, mo: string, appOnly: boolean) {
  const paddedDays1to30 = Array.from({ length: 30 }, (_, i) => `${String(i + 1).padStart(2, '0')}/${mo}/${yr}`);
  const day31AndUnpadded = [`31/${mo}/${yr}`, ...Array.from({ length: 9 }, (_, i) => `${i + 1}/${mo}/${yr}`)];
  const snaps = await Promise.all([
    db.collectionGroup('invoices').where('invoiceDate', '>=', `${yr}-${mo}`).where('invoiceDate', '<=', `${yr}-${mo}\uf8ff`).get().catch(() => null),
    db.collectionGroup('invoices').where('invoiceDate', 'in', paddedDays1to30).get().catch(() => null),
    db.collectionGroup('invoices').where('invoiceDate', 'in', day31AndUnpadded).get().catch(() => null),
  ]);
  const map = new Map<string, { companyId: string; id: string; data: any }>();
  for (const s of snaps) {
    if (!s) continue;
    for (const d of s.docs) {
      const parent = d.ref.parent.parent;
      if (!parent || parent.parent.id !== 'companies') continue;
      const data = d.data();
      if (appOnly && data.source !== 'prospectplus_app' && !data.appCreated) continue;
      map.set(`${parent.id}::${d.id}`, { companyId: parent.id, id: d.id, data });
    }
  }
  return Array.from(map.values());
}

function sanitizeDocKey(val: string): string {
  return val.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 60);
}

async function main() {
  const [novInvs, octInvs, svcSnap] = await Promise.all([
    fetchMonthInvoices('2026', '11', true),
    fetchMonthInvoices('2026', '10', false),
    db.collection('services').get(),
  ]);
  const firestoreServices = svcSnap.docs.map((d) => ({ docId: d.id, ...d.data() }));

  const octByComp = new Map<string, any[]>();
  for (const o of octInvs) {
    const arr = octByComp.get(o.companyId) || [];
    arr.push(o.data);
    octByComp.set(o.companyId, arr);
  }

  const uniqueCids = Array.from(new Set(novInvs.map((i) => i.companyId)));
  const compMap = new Map<string, any>();
  for (let i = 0; i < uniqueCids.length; i += 25) {
    const refs = uniqueCids.slice(i, i + 25).map((id) => db.collection('companies').doc(id));
    const snaps = await db.getAll(...refs);
    for (const s of snaps) {
      if (s.exists) compMap.set(s.id, s.data() || {});
    }
  }

  let backfilled = 0;
  const writes: Promise<any>[] = [];

  for (const inv of novInvs) {
    const compData = compMap.get(inv.companyId) || {};
    const compServices = Array.isArray(compData.services) ? compData.services : [];
    const octItems = (octByComp.get(inv.companyId) || []).flatMap((o) =>
      Array.isArray(o.items) ? o.items : []
    );
    const items = Array.isArray(inv.data.items) ? inv.data.items : [];

    // Group lines by canonical service name to handle mid-month split lines cleanly
    const seenKeys = new Set<string>();

    for (const item of items) {
      const name = String(item.service || item.itemName || '').trim();
      const lower = name.toLowerCase();
      if (!name || lower.includes('fuel surcharge') || lower.includes('administration fee')) {
        continue;
      }

      const catMatch = resolveServiceCatalogItem(
        item.itemCode || item.code || name || item.itemId,
        firestoreServices
      );
      if (item.itemType === 'extra' || catMatch?.itemType === 'extra') {
        continue;
      }

      const newRate = Number(item.rate ?? 0);
      if (!Number.isFinite(newRate) || newRate <= 0) continue;

      const compSvc = compServices.find((s: any) =>
        areSameServiceItem(s, item, firestoreServices)
      );
      const compRate = compSvc ? Number(compSvc.rate ?? compSvc.price ?? 0) : null;

      const octItem = octItems.find((o: any) =>
        areSameServiceItem(o, item, firestoreServices)
      );
      const octRate = octItem ? Number(octItem.rate ?? 0) : null;

      let previousRate: number | null = null;
      let rateSource: 'company_record' | 'previous_invoice' = 'company_record';

      if (octRate !== null && octRate > 0 && Math.abs(newRate - octRate) > 0.005) {
        previousRate = Number(octRate.toFixed(2));
        rateSource = 'previous_invoice';
      } else if (
        octRate === null &&
        compRate !== null &&
        compRate > 0 &&
        Math.abs(newRate - compRate) > 0.005
      ) {
        previousRate = Number(compRate.toFixed(2));
        rateSource = 'company_record';
      }

      if (previousRate === null) continue;

      const itemKey = `${inv.companyId}__${inv.id}__${sanitizeDocKey(
        String(catMatch?.code || item.itemCode || name)
      )}`;
      if (seenKeys.has(itemKey)) continue;
      seenKeys.add(itemKey);

      const updateRateMovingForward =
        compRate !== null && Math.abs(newRate - compRate) <= 0.005;

      const docRef = db.collection('invoice_rate_changes').doc(`backfill_${itemKey}`);
      const payload = {
        companyId: inv.companyId,
        companyName: String(
          compData.companyName || inv.data.companyName || inv.data.customerName || 'Customer'
        ).trim(),
        franchiseeId:
          String(
            inv.data.franchiseeId || compData.franchisee_id || compData.franchiseeId || ''
          ).trim() || null,
        franchiseeName:
          String(
            inv.data.franchiseeName || compData.franchisee || compData.franchiseeName || ''
          ).trim() || null,
        invoiceId: inv.id,
        invoiceDocumentId: String(inv.data.invoiceDocumentID || inv.id).trim(),
        billingMonth: '2026-11',
        periodStartDate: inv.data.periodStartDate ? String(inv.data.periodStartDate).trim() : null,
        periodEndDate: inv.data.periodEndDate ? String(inv.data.periodEndDate).trim() : null,
        mode: 'create' as const,
        itemName: name,
        itemCode: String(catMatch?.code || item.itemCode || '').trim() || null,
        previousRate,
        newRate: Number(newRate.toFixed(2)),
        rateSource,
        companyRateAtChange: compRate !== null ? Number(compRate.toFixed(2)) : null,
        updateRateMovingForward,
        status: 'pending_review',
        changedBy: String(inv.data.createdByUser?.name || 'System Backfill').trim(),
        changedByEmail: null,
        changedByUid: inv.data.createdByUser?.uid || null,
        changedAt: String(inv.data.createdAt || inv.data.invoiceDate || new Date().toISOString()),
        source: 'backfill_nov_2026',
        franchiseeChecks: [],
      };

      backfilled++;
      writes.push(docRef.set(payload, { merge: true }));
    }
  }

  await Promise.all(writes);
  console.log(`Backfilled ${backfilled} Nov 2026 rate change records into invoice_rate_changes.`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
