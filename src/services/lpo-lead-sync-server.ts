import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';

export interface LinkedRecordRef {
  id: string;
  collection: 'leads' | 'companies';
  companyName: string;
  status: string;
  franchisee?: string;
  isParent: boolean;
  scfAccepted: boolean;
}

export interface LinkedRecordsDiscovery {
  lpoLeadId: string;
  lpoLead: Record<string, any>;
  parents: LinkedRecordRef[];
  children: LinkedRecordRef[];
  hasAnyLinkedRecord: boolean;
}

function stripUndefined<T extends Record<string, any>>(obj: T): Record<string, any> {
  const result: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined) continue;
    if (v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date) && typeof (v as any).toDate !== 'function' && (v as any).constructor?.name === 'Object') {
      result[k] = stripUndefined(v);
    } else {
      result[k] = v;
    }
  }
  return result;
}

export function buildLpoServicesArrayServer(
  ampoRate: any,
  pmpoRate: any,
  packageRate: any,
  additionalBagRate: any,
  startDate?: string
) {
  const am = parseFloat(String(ampoRate)) || 0;
  const pm = parseFloat(String(pmpoRate)) || 0;
  const pkg = parseFloat(String(packageRate)) || 0;
  const add = parseFloat(String(additionalBagRate)) || 0;
  const todayStr = startDate || new Date().toISOString().split('T')[0];

  const services: any[] = [];
  if (am > 0) services.push({ startDate: todayStr, frequency: 'Adhoc', rate: am, name: 'AMPO' });
  if (pm > 0) services.push({ startDate: todayStr, frequency: 'Adhoc', rate: pm, name: 'PMPO' });
  if (pkg > 0) services.push({ startDate: todayStr, frequency: 'Adhoc', rate: pkg, name: 'Package: AMPO & PMPO' });
  if (add > 0) services.push({ startDate: todayStr, frequency: 'Adhoc', rate: add, name: 'Additional LPO Bag' });
  return services;
}

function toLinkedRecordRef(
  id: string,
  col: 'leads' | 'companies',
  data: Record<string, any>,
  isParent: boolean
): LinkedRecordRef {
  return {
    id,
    collection: col,
    companyName: String(data.companyName || data.lpoLeadName || id),
    status: String(data.status || 'Unknown'),
    franchisee: data.franchisee ? String(data.franchisee) : undefined,
    isParent,
    scfAccepted: Boolean(data.scfAccepted || data.scfStatus === 'Accepted' || data.status === 'SCF Accepted'),
  };
}

/**
 * Discovers all CRM Parent and Child records in both `leads` and `companies`
 * that are linked to the given `lpo_leads` document.
 */
export async function discoverLinkedCrmRecords(lpoLeadId: string): Promise<LinkedRecordsDiscovery | null> {
  const db = getFirestore(adminApp);
  const lpoSnap = await db.collection('lpo_leads').doc(lpoLeadId).get();
  if (!lpoSnap.exists) return null;

  const lpoLead = lpoSnap.data() || {};
  const parentMap = new Map<string, { ref: LinkedRecordRef; data: Record<string, any> }>();
  const childMap = new Map<string, { ref: LinkedRecordRef; data: Record<string, any> }>();

  const candidateParentIds = new Set<string>();
  for (const field of ['createdParentLeadId', 'linkedLeadId', 'parentLeadId', 'linkedCustomerId']) {
    const val = lpoLead[field];
    if (val && typeof val === 'string' && val.trim()) {
      candidateParentIds.add(val.trim());
    }
  }

  const candidateChildIds = new Set<string>();
  if (Array.isArray(lpoLead.createdChildLeadIds)) {
    for (const cId of lpoLead.createdChildLeadIds) {
      if (cId && typeof cId === 'string' && cId.trim()) {
        candidateChildIds.add(cId.trim());
      }
    }
  }

  // Query both `leads` and `companies` by lpoLeadId / linkedLpoLeadId
  for (const col of ['leads', 'companies'] as const) {
    const [q1, q2] = await Promise.all([
      db.collection(col).where('lpoLeadId', '==', lpoLeadId).get(),
      db.collection(col).where('linkedLpoLeadId', '==', lpoLeadId).get(),
    ]);

    for (const snap of [...q1.docs, ...q2.docs]) {
      const data = snap.data() || {};
      const key = `${col}:${snap.id}`;
      const isChild = Boolean(data.isChildLead || (data.parentLeadId && data.parentLeadId !== snap.id));
      if (isChild) {
        if (!childMap.has(key)) {
          childMap.set(key, { ref: toLinkedRecordRef(snap.id, col, data, false), data });
        }
      } else {
        candidateParentIds.add(snap.id);
        if (!parentMap.has(key)) {
          parentMap.set(key, { ref: toLinkedRecordRef(snap.id, col, data, true), data });
        }
      }
    }
  }

  // Fetch explicit candidate parent IDs across both `leads` and `companies`
  for (const pId of Array.from(candidateParentIds)) {
    for (const col of ['leads', 'companies'] as const) {
      const key = `${col}:${pId}`;
      if (!parentMap.has(key)) {
        const snap = await db.collection(col).doc(pId).get();
        if (snap.exists) {
          const data = snap.data() || {};
          parentMap.set(key, { ref: toLinkedRecordRef(snap.id, col, data, true), data });
        }
      }

      // Also discover any child records pointing to this parent
      const [c1, c2] = await Promise.all([
        db.collection(col).where('parentLeadId', '==', pId).get(),
        db.collection(col).where('createdParentLeadId', '==', pId).get(),
      ]);
      for (const cSnap of [...c1.docs, ...c2.docs]) {
        if (cSnap.id === pId) continue;
        const cKey = `${col}:${cSnap.id}`;
        if (!childMap.has(cKey)) {
          childMap.set(cKey, {
            ref: toLinkedRecordRef(cSnap.id, col, cSnap.data() || {}, false),
            data: cSnap.data() || {},
          });
        }
      }
    }
  }

  // Fetch explicit candidate child IDs across both `leads` and `companies`
  for (const cId of Array.from(candidateChildIds)) {
    for (const col of ['leads', 'companies'] as const) {
      const key = `${col}:${cId}`;
      if (!childMap.has(key)) {
        const snap = await db.collection(col).doc(cId).get();
        if (snap.exists) {
          const data = snap.data() || {};
          childMap.set(key, { ref: toLinkedRecordRef(snap.id, col, data, false), data });
        }
      }
    }
  }

  const parents = Array.from(parentMap.values()).map((v) => v.ref);
  const children = Array.from(childMap.values()).map((v) => v.ref);

  return {
    lpoLeadId,
    lpoLead,
    parents,
    children,
    hasAnyLinkedRecord: parents.length > 0 || children.length > 0,
  };
}

/**
 * Updates `lpo_leads/{lpoLeadId}` and propagates all changed details to every
 * linked Parent and Child record in both `leads` and `companies` (plus contacts & activity).
 * Never creates new lead or company documents.
 */
export async function syncLpoLeadToLinkedRecords(
  lpoLeadId: string,
  rawUpdates: Record<string, any>,
  author: string = 'System User'
) {
  const db = getFirestore(adminApp);
  const lpoRef = db.collection('lpo_leads').doc(lpoLeadId);
  const lpoSnap = await lpoRef.get();
  if (!lpoSnap.exists) {
    throw new Error(`LPO Lead ${lpoLeadId} not found`);
  }

  const existingLpo = lpoSnap.data() || {};
  const cleanUpdates = stripUndefined(rawUpdates);

  // Build normalized servicesAndRates if any rate/op field is present
  const mergedLpo = { ...existingLpo, ...cleanUpdates };
  if (
    cleanUpdates.ampoRate !== undefined ||
    cleanUpdates.pmpoRate !== undefined ||
    cleanUpdates.packageRate !== undefined ||
    cleanUpdates.additionalBagRate !== undefined ||
    cleanUpdates.operatesCollectionDelivery !== undefined ||
    cleanUpdates.lastDailySweepTime !== undefined ||
    cleanUpdates.franchiseeAccess !== undefined ||
    cleanUpdates.inductedByKerry !== undefined
  ) {
    cleanUpdates.servicesAndRates = {
      ...(existingLpo.servicesAndRates || {}),
      ampoRate: parseFloat(String(mergedLpo.ampoRate ?? 0)) || 0,
      pmpoRate: parseFloat(String(mergedLpo.pmpoRate ?? 0)) || 0,
      packageRate: parseFloat(String(mergedLpo.packageRate ?? 0)) || 0,
      additionalBagRate: parseFloat(String(mergedLpo.additionalBagRate ?? 0)) || 0,
      inductedByKerry: mergedLpo.inductedByKerry ?? existingLpo.inductedByKerry,
      operatesCollectionDelivery: mergedLpo.operatesCollectionDelivery ?? existingLpo.operatesCollectionDelivery,
      lastDailySweepTime: mergedLpo.lastDailySweepTime ?? existingLpo.lastDailySweepTime,
      franchiseeAccess: mergedLpo.franchiseeAccess ?? existingLpo.franchiseeAccess,
    };
  }

  // Keep lpoContact* aliases in sync on lpo_leads
  if (cleanUpdates.lpoOwnerName !== undefined) cleanUpdates.lpoContactName = cleanUpdates.lpoOwnerName;
  if (cleanUpdates.email !== undefined) cleanUpdates.lpoContactEmail = cleanUpdates.email;
  if (cleanUpdates.phone !== undefined) cleanUpdates.lpoContactPhone = cleanUpdates.phone;

  await lpoRef.update({
    ...cleanUpdates,
    updatedAt: FieldValue.serverTimestamp(),
  });

  const discovery = await discoverLinkedCrmRecords(lpoLeadId);
  if (!discovery) {
    return { success: true, updatedParents: [], updatedChildren: [] };
  }

  const latestLpo = discovery.lpoLead;
  const nowIso = new Date().toISOString();

  const hasName = cleanUpdates.lpoName !== undefined;
  const hasOwner = cleanUpdates.lpoOwnerName !== undefined;
  const hasEmail = cleanUpdates.email !== undefined;
  const hasPhone = cleanUpdates.phone !== undefined;
  const hasAbn = cleanUpdates.abn !== undefined;
  const hasAddress =
    cleanUpdates.address1 !== undefined ||
    cleanUpdates.address2 !== undefined ||
    cleanUpdates.city !== undefined ||
    cleanUpdates.state !== undefined ||
    cleanUpdates.postcode !== undefined ||
    cleanUpdates.lat !== undefined ||
    cleanUpdates.lng !== undefined ||
    cleanUpdates.linkedPartnerLocationId !== undefined ||
    cleanUpdates.linkedPartnerLocationName !== undefined;
  const hasRates =
    cleanUpdates.ampoRate !== undefined ||
    cleanUpdates.pmpoRate !== undefined ||
    cleanUpdates.packageRate !== undefined ||
    cleanUpdates.additionalBagRate !== undefined;
  const hasOps =
    cleanUpdates.operatesCollectionDelivery !== undefined ||
    cleanUpdates.lastDailySweepTime !== undefined ||
    cleanUpdates.franchiseeAccess !== undefined ||
    cleanUpdates.inductedByKerry !== undefined;
  const hasFranchisees = Array.isArray(cleanUpdates.linkedFranchisees);

  const primaryContact = {
    name: String(latestLpo.lpoOwnerName || latestLpo.lpoContactName || 'LPO Owner'),
    email: String(latestLpo.email || latestLpo.lpoContactEmail || ''),
    phone: String(latestLpo.phone || latestLpo.lpoContactPhone || ''),
    mobile: String(latestLpo.phone || latestLpo.lpoContactPhone || ''),
    isPrimary: true,
  };

  const buildTargetPayload = (targetData: Record<string, any>, isParent: boolean) => {
    const payload: Record<string, any> = {};

    if (hasName) {
      const baseName = String(latestLpo.lpoName || '').trim();
      if (baseName) {
        payload.lpoLeadName = baseName;
        if (isParent) {
          payload.companyName = baseName;
        } else {
          const zeeName = String(targetData.franchisee || '').trim();
          payload.companyName = zeeName ? `${baseName} - ${zeeName}` : baseName;
        }
      }
    }

    if (hasAbn) payload.abn = String(latestLpo.abn || '').trim();
    if (hasPhone) payload.customerPhone = String(latestLpo.phone || '');
    if (hasEmail) payload.customerServiceEmail = String(latestLpo.email || '');

    if (hasOwner || hasEmail || hasPhone) {
      const existingContacts = Array.isArray(targetData.contacts) ? [...targetData.contacts] : [];
      if (existingContacts.length > 0) {
        const idx = existingContacts.findIndex((c: any) => c?.isPrimary);
        const targetIdx = idx >= 0 ? idx : 0;
        existingContacts[targetIdx] = {
          ...existingContacts[targetIdx],
          ...primaryContact,
        };
        payload.contacts = existingContacts;
      } else {
        payload.contacts = [primaryContact];
      }
    }

    if (hasAddress) {
      const addr2 = String(latestLpo.address2 || '').trim();
      const addr1 = String(latestLpo.address1 || '').trim();
      const city = String(latestLpo.city || '');
      const state = String(latestLpo.state || '');
      const postcode = String(latestLpo.postcode || '');

      payload.address1 = addr2;
      payload.street = addr1;
      payload.city = city;
      payload.state = state;
      payload.zip = postcode;
      if (latestLpo.lat !== undefined && latestLpo.lat !== '') payload.latitude = latestLpo.lat;
      if (latestLpo.lng !== undefined && latestLpo.lng !== '') payload.longitude = latestLpo.lng;
      if (latestLpo.linkedPartnerLocationId !== undefined) {
        payload.linkedPartnerLocationId = latestLpo.linkedPartnerLocationId || null;
      }
      if (latestLpo.linkedPartnerLocationName !== undefined) {
        payload.linkedPartnerLocationName = latestLpo.linkedPartnerLocationName || null;
      }
      payload.address = stripUndefined({
        ...(typeof targetData.address === 'object' && targetData.address ? targetData.address : {}),
        address1: addr2 || undefined,
        street: addr1,
        city,
        state,
        zip: postcode,
        country: 'Australia',
        lat: latestLpo.lat ?? undefined,
        lng: latestLpo.lng ?? undefined,
        partnerLocationId: latestLpo.linkedPartnerLocationId || undefined,
        partnerLocationName: latestLpo.linkedPartnerLocationName || undefined,
      });
    }

    const isScfLocked = Boolean(
      targetData.scfAccepted || targetData.scfStatus === 'Accepted' || targetData.status === 'SCF Accepted'
    );
    if (hasRates && !isScfLocked) {
      const am = parseFloat(String(latestLpo.ampoRate ?? 0)) || 0;
      const pm = parseFloat(String(latestLpo.pmpoRate ?? 0)) || 0;
      const pkg = parseFloat(String(latestLpo.packageRate ?? 0)) || 0;
      const add = parseFloat(String(latestLpo.additionalBagRate ?? 0)) || 0;
      payload.ampoRate = am;
      payload.pmpoRate = pm;
      payload.packageRate = pkg;
      payload.additionalBagRate = add;
      payload.services = buildLpoServicesArrayServer(am, pm, pkg, add);
    }

    if (hasOps) {
      if (cleanUpdates.operatesCollectionDelivery !== undefined) {
        payload.operatesCollectionDelivery = latestLpo.operatesCollectionDelivery;
      }
      if (cleanUpdates.lastDailySweepTime !== undefined) {
        payload.lastDailySweepTime = latestLpo.lastDailySweepTime;
      }
      if (cleanUpdates.franchiseeAccess !== undefined) {
        payload.franchiseeAccess = latestLpo.franchiseeAccess;
      }
      if (cleanUpdates.inductedByKerry !== undefined) {
        payload.inductedByKerry = latestLpo.inductedByKerry;
      }
    }

    if (hasFranchisees && isParent) {
      const linkedIds = Array.from(
        new Set(
          (latestLpo.linkedFranchisees || [])
            .map((f: any) => String(f?.franchiseeId || '').trim())
            .filter((id: string) => id && id !== '435')
        )
      );
      payload.linkedFranchiseeIds = linkedIds;
      payload.custentity_lpo_linked_franchisees = linkedIds.join(',');
    }

    payload.updatedAt = nowIso;
    return stripUndefined(payload);
  };

  const updatedParents: LinkedRecordRef[] = [];
  const updatedChildren: LinkedRecordRef[] = [];

  const allTargets = [...discovery.parents, ...discovery.children];
  for (const target of allTargets) {
    const docRef = db.collection(target.collection).doc(target.id);
    const snap = await docRef.get();
    if (!snap.exists) continue;
    const data = snap.data() || {};
    const updatePayload = buildTargetPayload(data, target.isParent);

    if (Object.keys(updatePayload).length > 0) {
      await docRef.update(updatePayload);

      // Keep primary contact in subcollection in sync
      if (hasOwner || hasEmail || hasPhone) {
        const contactsCol = docRef.collection('contacts');
        const cSnap = await contactsCol.get();
        if (!cSnap.empty) {
          const primaryDoc = cSnap.docs.find((d) => d.data()?.isPrimary) || cSnap.docs[0];
          await primaryDoc.ref.update(stripUndefined(primaryContact));
        } else {
          await contactsCol.add(
            stripUndefined({
              ...primaryContact,
              syncedWithNetSuite: false,
              createdAt: nowIso,
            })
          );
        }
      }

      await docRef.collection('activity').add({
        type: 'Update',
        notes: `Details synchronized from LPO Lead (${latestLpo.lpoName || lpoLeadId}).`,
        author,
        date: nowIso,
        syncedWithNetSuite: false,
      });

      if (target.isParent) {
        updatedParents.push(target);
      } else {
        updatedChildren.push(target);
      }
    }
  }

  await lpoRef.collection('activity').add({
    type: 'Update',
    notes: `Updated LPO Lead details and synced to ${updatedParents.length} parent and ${updatedChildren.length} child CRM record(s).`,
    author,
    createdAt: FieldValue.serverTimestamp(),
  });

  return {
    success: true,
    updatedParents,
    updatedChildren,
    lpoLead: latestLpo,
  };
}

/**
 * Deletes all linked Parent and Child documents across `leads` and `companies`
 * (or verifies they are already deleted) before removing the link fields on `lpo_leads/{lpoLeadId}`.
 */
export async function unlinkAndDeleteCrmRecords(
  lpoLeadId: string,
  mode: 'delete_and_unlink' | 'verify_unlinked',
  author: string = 'System User'
) {
  const db = getFirestore(adminApp);
  const discovery = await discoverLinkedCrmRecords(lpoLeadId);
  if (!discovery) {
    return { success: false, status: 404, error: `LPO Lead ${lpoLeadId} not found.` };
  }

  const allLinked = [...discovery.parents, ...discovery.children];

  if (mode === 'verify_unlinked' && allLinked.length > 0) {
    return {
      success: false,
      status: 409,
      error: `Cannot remove link: ${allLinked.length} linked CRM record(s) still exist in the database. Delete them first.`,
      remainingRecords: allLinked,
    };
  }

  let deletedCount = 0;
  if (mode === 'delete_and_unlink') {
    for (const rec of allLinked) {
      await db.recursiveDelete(db.collection(rec.collection).doc(rec.id));
      deletedCount++;
    }
  }

  const lpoRef = db.collection('lpo_leads').doc(lpoLeadId);
  await lpoRef.update({
    isConverted: false,
    createdParentLeadId: FieldValue.delete(),
    createdChildLeadIds: FieldValue.delete(),
    linkedLeadId: FieldValue.delete(),
    linkedCustomerId: FieldValue.delete(),
    linkedLeadCompanyName: FieldValue.delete(),
    rawCustomerName: FieldValue.delete(),
    convertedAt: FieldValue.delete(),
    status: 'Franchisees Assigned',
    conversionStep: 1,
    updatedAt: FieldValue.serverTimestamp(),
  });

  await lpoRef.collection('activity').add({
    type: 'ConversionReset',
    notes:
      mode === 'delete_and_unlink'
        ? `Deleted ${deletedCount} linked CRM Parent/Child record(s) across leads/companies and removed link from LPO Lead.`
        : `Verified no linked CRM leads/companies remain and removed link from LPO Lead.`,
    author,
    createdAt: FieldValue.serverTimestamp(),
  });

  return {
    success: true,
    status: 200,
    deletedCount,
  };
}
