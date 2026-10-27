import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  SpecialCustomerType,
  SpecialBillingRole,
  cleanSpecialCustomerName,
  resolveSpecialCustomerInfo,
  getSpecialCustomerPrefix,
} from '@/lib/special-customer-utils';

export interface BackfillSummary {
  scanned: { leads: number; companies: number };
  specialAccountsFound: number;
  pairsLinked: number;
  totalUpdated: number;
  secureCashCount: number;
  neoPostCount: number;
}

/**
 * Scans 'leads' and 'companies' collections, detects special customer accounts (Secure Cash & NeoPost),
 * establishes bi-directional links between parent-billed and direct-billed pairs, and sets explicit fields.
 */
export async function backfillSpecialCustomerLinks(options: { dryRun?: boolean; limit?: number } = {}): Promise<BackfillSummary> {
  const db = getFirestore(adminApp);
  const collections: Array<'leads' | 'companies'> = ['leads', 'companies'];

  interface SpecialItem {
    id: string;
    collection: 'leads' | 'companies';
    ref: FirebaseFirestore.DocumentReference;
    rawName: string;
    cleanName: string;
    type: SpecialCustomerType;
    role: SpecialBillingRole;
    existingLinkedId?: string;
    existingGroupId?: string;
  }

  const specialItems: SpecialItem[] = [];
  const scanned = { leads: 0, companies: 0 };

  for (const colName of collections) {
    let queryRef: FirebaseFirestore.Query = db.collection(colName);
    if (options.limit) {
      queryRef = queryRef.limit(options.limit);
    }
    const snap = await queryRef.get();
    scanned[colName] = snap.size;

    for (const doc of snap.docs) {
      const data = doc.data();
      const resolved = resolveSpecialCustomerInfo(data);
      if (resolved.isSpecial && resolved.type) {
        specialItems.push({
          id: doc.id,
          collection: colName,
          ref: doc.ref,
          rawName: data.companyName || data.name || '',
          cleanName: resolved.cleanName,
          type: resolved.type,
          role: resolved.role || (resolved.hasPrefix ? 'Parent Company' : 'End Customer'),
          existingLinkedId: data.linkedSpecialAccountId,
          existingGroupId: data.specialCustomerGroupId,
        });
      }
    }
  }

  // Group items by: cleanName + "_" + type
  const groups = new Map<string, SpecialItem[]>();
  for (const item of specialItems) {
    const key = `${item.cleanName.toLowerCase()}_${item.type.toLowerCase()}`;
    const list = groups.get(key) || [];
    list.push(item);
    groups.set(key, list);
  }

  let pairsLinked = 0;
  let secureCashCount = 0;
  let neoPostCount = 0;

  const updates: Array<{ ref: FirebaseFirestore.DocumentReference; payload: any }> = [];

  for (const [key, items] of groups.entries()) {
    const parentItem = items.find(i => i.role === 'Parent Company');
    const customerItem = items.find(i => i.role === 'End Customer');

    const type = items[0].type;
    if (type === 'Secure Cash') secureCashCount += items.length;
    else if (type === 'NeoPost') neoPostCount += items.length;

    const groupId =
      parentItem?.existingGroupId ||
      customerItem?.existingGroupId ||
      `sc_grp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    if (parentItem && customerItem && items.length === 2) {
      pairsLinked++;

      // Update parent item
      updates.push({
        ref: parentItem.ref,
        payload: {
          specialCustomerType: type,
          specialBillingRole: 'Parent Company',
          linkedSpecialAccountId: customerItem.id,
          linkedSpecialAccountCollection: customerItem.collection,
          linkedSpecialAccountName: customerItem.rawName,
          specialCustomerGroupId: groupId,
          updatedAt: new Date().toISOString(),
        },
      });

      // Update customer item
      updates.push({
        ref: customerItem.ref,
        payload: {
          specialCustomerType: type,
          specialBillingRole: 'End Customer',
          linkedSpecialAccountId: parentItem.id,
          linkedSpecialAccountCollection: parentItem.collection,
          linkedSpecialAccountName: parentItem.rawName,
          specialCustomerGroupId: groupId,
          updatedAt: new Date().toISOString(),
        },
      });
    } else {
      // Individual items (unpaired or multiple)
      for (const item of items) {
        updates.push({
          ref: item.ref,
          payload: {
            specialCustomerType: type,
            specialBillingRole: item.role,
            specialCustomerGroupId: groupId,
            updatedAt: new Date().toISOString(),
          },
        });
      }
    }
  }

  // Commit updates unless dryRun
  if (!options.dryRun && updates.length > 0) {
    const CHUNK_SIZE = 450;
    for (let i = 0; i < updates.length; i += CHUNK_SIZE) {
      const chunk = updates.slice(i, i + CHUNK_SIZE);
      const batch = db.batch();
      for (const u of chunk) {
        batch.set(u.ref, u.payload, { merge: true });
      }
      await batch.commit();
    }
  }

  return {
    scanned,
    specialAccountsFound: specialItems.length,
    pairsLinked,
    totalUpdated: updates.length,
    secureCashCount,
    neoPostCount,
  };
}
