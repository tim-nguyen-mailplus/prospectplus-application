'use server';

import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendNewLeadToNetSuite } from '@/services/netsuite';
import type { Lead, Contact, Address } from '@/lib/types';

const db = getFirestore(adminApp);

export interface RekeyResult {
  success: boolean;
  newDocId?: string;
  error?: string;
  message?: string;
}

/**
 * Syncs a lead with NetSuite and re-keys its Firestore document ID from alphanumeric to the numeric NetSuite Internal ID.
 * If NetSuite fails, the temporary alphanumeric document is retained and updated with failure tracking metadata.
 */
export async function rekeyLeadToNetSuite(leadId: string): Promise<RekeyResult> {
  if (!leadId) {
    return { success: false, error: 'Lead ID is required.' };
  }

  // 1. Determine collection ('leads' or 'companies')
  let colName: 'leads' | 'companies' = 'leads';
  let sourceRef = db.collection('leads').doc(leadId);
  let docSnap = await sourceRef.get();

  if (!docSnap.exists) {
    colName = 'companies';
    sourceRef = db.collection('companies').doc(leadId);
    docSnap = await sourceRef.get();
  }

  if (!docSnap.exists) {
    return { success: false, error: `Document with ID ${leadId} not found.` };
  }

  const data = docSnap.data() as any;

  // Check if doc is already numeric
  const isAlreadyNumeric = /^\d+$/.test(leadId);
  if (isAlreadyNumeric) {
    return {
      success: true,
      newDocId: leadId,
      message: 'Lead document ID is already numeric and synced with NetSuite.',
    };
  }

  // 2. Fetch primary contact
  const contactsSnap = await db.collection(colName).doc(leadId).collection('contacts').get();
  let primaryContact: any = null;
  const contactsList: any[] = [];

  contactsSnap.docs.forEach((cDoc) => {
    const cData: any = { id: cDoc.id, ...cDoc.data() };
    contactsList.push(cData);
    if (cData.isPrimary || !primaryContact) {
      primaryContact = cData;
    }
  });

  const rawName = primaryContact?.name || data.contactName || data.lpoOwnerName || 'Primary Contact';
  const nameParts = rawName.trim().split(' ');

  const contactInfo = {
    firstName: primaryContact?.firstName || nameParts[0] || 'Primary',
    lastName: primaryContact?.lastName || nameParts.slice(1).join(' ') || 'Contact',
    title: primaryContact?.title || 'Primary Contact',
    email: primaryContact?.email || data.contactEmail || data.customerServiceEmail || data.email || '',
    phone: primaryContact?.phone || primaryContact?.mobile || data.contactPhone || data.customerPhone || data.phone || '',
  };

  // 3. Resolve parent NetSuite ID if child of multi-site or LPO lead
  let parentNetSuiteId: string | undefined = undefined;
  if (data.parentLeadId) {
    if (/^\d+$/.test(String(data.parentLeadId))) {
      parentNetSuiteId = String(data.parentLeadId);
    } else {
      try {
        const pSnapLeads = await db.collection('leads').doc(data.parentLeadId).get();
        if (pSnapLeads.exists) {
          const pData = pSnapLeads.data() || {};
          parentNetSuiteId = pData.internalid || pData.netsuiteId || (pData.id && /^\d+$/.test(String(pData.id)) ? String(pData.id) : undefined) || pData.prospectPlusId || pSnapLeads.id;
        } else {
          const pSnapCompanies = await db.collection('companies').doc(data.parentLeadId).get();
          if (pSnapCompanies.exists) {
            const pData = pSnapCompanies.data() || {};
            parentNetSuiteId = pData.internalid || pData.netsuiteId || (pData.id && /^\d+$/.test(String(pData.id)) ? String(pData.id) : undefined) || pData.prospectPlusId || pSnapCompanies.id;
          }
        }
      } catch (e) {
        console.warn('Failed to resolve parent NetSuite ID for re-keying:', e);
      }
    }
  }

  // 3b. Resolve LPO Lead ID if available
  let resolvedLpoLeadId: string | undefined = data.lpoLeadId || data.linkedLpoLeadId;
  if (!resolvedLpoLeadId && data.parentLeadId) {
    try {
      const pSnapLeads = await db.collection('leads').doc(data.parentLeadId).get();
      if (pSnapLeads.exists) {
        const pData = pSnapLeads.data() || {};
        resolvedLpoLeadId = pData.lpoLeadId || pData.linkedLpoLeadId;
      }
    } catch (e) {}
  }
  if (!resolvedLpoLeadId) {
    try {
      const targetParentId = data.isParentLead ? leadId : (data.parentLeadId || leadId);
      const lpoSnap1 = await db.collection('lpo_leads').where('createdParentLeadId', '==', targetParentId).limit(1).get();
      if (!lpoSnap1.empty) {
        resolvedLpoLeadId = lpoSnap1.docs[0].id;
      } else {
        const lpoSnap2 = await db.collection('lpo_leads').where('createdChildLeadIds', 'array-contains', leadId).limit(1).get();
        if (!lpoSnap2.empty) {
          resolvedLpoLeadId = lpoSnap2.docs[0].id;
        }
      }
    } catch (e) {}
  }

  // 4. Construct NetSuite payload
  const address: Address = data.address || {
    street: (data as any).street || '',
    city: (data as any).city || '',
    state: (data as any).state || '',
    zip: (data as any).zip || '',
    country: 'Australia',
  };

  const isLpoLead = Boolean(
    data.bucket === 'lpo_network' ||
    data.bucket === 'lpo_plus' ||
    data.lpoLeadId ||
    data.linkedLpoLeadId ||
    resolvedLpoLeadId ||
    data.source === 'LPO Lead Conversion' ||
    data.leadSource === 'LPO Expressions of Interest' ||
    data.campaign === 'LPO Network Onboarding' ||
    data.isLpoLead
  );
  const isLpoParent = isLpoLead && Boolean(data.isParentLead || (!data.isChildLead && !data.parentLeadId));

  const rawCompanyName = (data.companyName || data.lpoName || 'Unknown Company').trim();
  const formattedCompanyName = isLpoParent
    ? `${rawCompanyName.replace(/\s*-\s*Parent$/i, '').replace(/\s+LPO$/i, '').trim()} LPO - Parent`
    : rawCompanyName;

  // 4b. For Parent LPO Lead, resolve comma-separated linked franchisee IDs (empty for all other calls)
  let linkedFranchiseeIdsCsv = '';
  if (isLpoParent) {
    const zeeIdSet = new Set<string>();
    const addZeeId = (val: any) => {
      if (!val) return;
      const s = String(val).trim();
      if (s && s !== '435') {
        zeeIdSet.add(s);
      }
    };
    const collectFromRecord = (rec: any) => {
      if (!rec) return;
      if (rec.custentity_lpo_linked_franchisees) {
        String(rec.custentity_lpo_linked_franchisees)
          .split(',')
          .forEach((id) => addZeeId(id));
      }
      if (Array.isArray(rec.linkedFranchiseeIds)) {
        rec.linkedFranchiseeIds.forEach((id: any) => addZeeId(id));
      }
      if (Array.isArray(rec.linkedLPOFranchisees)) {
        rec.linkedLPOFranchisees.forEach((id: any) => addZeeId(id));
      }
      if (Array.isArray(rec.linkedFranchisees)) {
        rec.linkedFranchisees.forEach((lf: any) => {
          if (typeof lf === 'object' && lf !== null) {
            addZeeId(lf.franchiseeId || lf.internalId || lf.id);
          } else if (typeof lf === 'string' && /^\d+$/.test(lf.trim())) {
            addZeeId(lf);
          }
        });
      }
    };

    collectFromRecord(data);

    // Check linked lpo_leads document
    let lpoChildLeadIds: string[] = [];
    if (resolvedLpoLeadId) {
      try {
        const lpoSnap = await db.collection('lpo_leads').doc(resolvedLpoLeadId).get();
        if (lpoSnap.exists) {
          const lpoData = lpoSnap.data() || {};
          collectFromRecord(lpoData);
          if (Array.isArray(lpoData.createdChildLeadIds)) {
            lpoChildLeadIds = lpoData.createdChildLeadIds;
          }
        }
      } catch (e) {}
    }

    // Check child leads linked to this Parent LPO lead
    try {
      const childSnap = await db.collection('leads').where('parentLeadId', '==', leadId).get();
      childSnap.docs.forEach((cDoc) => {
        const cData = cDoc.data() || {};
        addZeeId(cData.franchisee_id || cData.franchiseeInternalId);
      });

      const extraChildIds = Array.from(
        new Set([...(Array.isArray(data.createdChildLeadIds) ? data.createdChildLeadIds : []), ...lpoChildLeadIds])
      );
      for (const cId of extraChildIds) {
        if (!childSnap.docs.some((d) => d.id === cId)) {
          const cDoc = await db.collection('leads').doc(String(cId)).get();
          if (cDoc.exists) {
            const cData = cDoc.data() || {};
            addZeeId(cData.franchisee_id || cData.franchiseeInternalId);
          }
        }
      }
    } catch (e) {}

    linkedFranchiseeIdsCsv = Array.from(zeeIdSet).join(',');
  }

  const netSuitePayload = {
    companyName: formattedCompanyName,
    websiteUrl: data.websiteUrl,
    customerPhone: contactInfo.phone || data.customerPhone,
    customerServiceEmail: contactInfo.email || data.customerServiceEmail,
    abn: data.abn,
    address,
    contact: contactInfo,
    campaign: data.campaign || 'LPO Network Onboarding',
    bucket: data.bucket || 'lpo_network',
    dialerAssigned: data.dialerAssigned,
    salesRepAssigned: data.salesRepAssigned,
    fieldRepAssigned: data.fieldRepAssigned,
    accountManagerAssigned: data.accountManagerAssigned,
    franchiseeName: data.franchisee,
    franchiseeInternalId: data.franchisee_id || data.franchiseeInternalId,
    parentLeadId: parentNetSuiteId || data.parentLeadId,
    parentId: parentNetSuiteId || data.parentLeadId,
    leadType: data.leadType || 'Service',
    source: data.source || 'LPO Lead Conversion',
    leadSource: data.leadSource || 'LPO Expressions of Interest',
    isParentLead: Boolean(data.isParentLead),
    isChildLead: Boolean(data.isChildLead),
    lpoLeadId: resolvedLpoLeadId || '',
    linkedLpoLeadId: resolvedLpoLeadId || '',
    custentity_lpo_linked_franchisees: isLpoParent ? linkedFranchiseeIdsCsv : '',
  };

  // 5. Call NetSuite Scriptlet 2194
  try {
    const nsResult = await sendNewLeadToNetSuite(netSuitePayload as any);

    if (!nsResult.success || !nsResult.leadId) {
      const errorMsg = nsResult.message || 'NetSuite API failed to create lead.';

      // Track failure on temporary alphanumeric document
      await sourceRef.update({
        syncedWithNetSuite: false,
        netSuiteSyncStatus: 'failed',
        netSuiteSyncError: errorMsg,
        netSuiteSyncAttemptedAt: new Date().toISOString(),
        netSuiteSyncAttemptCount: FieldValue.increment(1),
      });

      return {
        success: false,
        error: errorMsg,
      };
    }

    const newNumericId = String(nsResult.leadId);

    // 6. Re-keying: Copy document data to new numeric document ID
    const newRef = db.collection(colName).doc(newNumericId);

    const updatedData = {
      ...data,
      id: newNumericId,
      internalid: newNumericId,
      syncedWithNetSuite: true,
      netSuiteSyncStatus: 'synced',
      netSuiteSyncError: null,
      netSuiteSyncAttemptedAt: new Date().toISOString(),
      updatedAt: FieldValue.serverTimestamp(),
      ...(data.prospectPlusId ? {} : { prospectPlusId: `MP${newNumericId}` }),
      ...(nsResult.salesRecordInternalId ? { salesRecordInternalId: nsResult.salesRecordInternalId } : {}),
    };

    const batch = db.batch();
    batch.set(newRef, updatedData, { merge: true });

    // Copy all subcollections dynamically
    const subcollections = await sourceRef.listCollections();
    for (const subRef of subcollections) {
      const subSnap = await subRef.get();
      subSnap.docs.forEach((sDoc) => {
        const destDocRef = newRef.collection(subRef.id).doc(sDoc.id);
        batch.set(destDocRef, sDoc.data());
      });
    }

    // Add re-keying activity log
    const rekeyActivityRef = newRef.collection('activity').doc();
    batch.set(rekeyActivityRef, {
      type: 'Update',
      date: new Date().toISOString(),
      notes: `Lead record successfully created in NetSuite (NetSuite ID: ${newNumericId}) and document re-keyed from temporary alphanumeric ID ${leadId}.`,
      author: 'NetSuite Sync Engine',
      source: 'netsuite_rekey',
    });

    // Commit new numeric document and subcollections
    await batch.commit();

    // Delete old alphanumeric document & subcollections
    try {
      const deleteBatch = db.batch();
      for (const subRef of subcollections) {
        const subSnap = await subRef.get();
        subSnap.docs.forEach((sDoc) => {
          deleteBatch.delete(sDoc.ref);
        });
      }
      deleteBatch.delete(sourceRef);
      await deleteBatch.commit();
    } catch (cleanupErr) {
      console.warn(`Original alphanumeric doc cleanup warning for ${leadId}:`, cleanupErr);
    }

    // Update corresponding lpo_leads document(s) with new numeric ID
    try {
      const lpoDocsMap = new Map<string, FirebaseFirestore.DocumentReference>();

      // 1. Check by createdParentLeadId == leadId
      const lpoSnap1 = await db.collection('lpo_leads').where('createdParentLeadId', '==', leadId).get();
      lpoSnap1.docs.forEach((doc) => lpoDocsMap.set(doc.id, doc.ref));

      // 2. Check by linkedLeadId == leadId
      const lpoSnap2 = await db.collection('lpo_leads').where('linkedLeadId', '==', leadId).get();
      lpoSnap2.docs.forEach((doc) => lpoDocsMap.set(doc.id, doc.ref));

      // 3. Check by createdChildLeadIds array-contains leadId
      const lpoSnap3 = await db.collection('lpo_leads').where('createdChildLeadIds', 'array-contains', leadId).get();
      lpoSnap3.docs.forEach((doc) => lpoDocsMap.set(doc.id, doc.ref));

      // 4. Direct lpoLeadId reference if present
      if (resolvedLpoLeadId) {
        lpoDocsMap.set(resolvedLpoLeadId, db.collection('lpo_leads').doc(resolvedLpoLeadId));
      }

      for (const [lpoId, lpoRef] of lpoDocsMap.entries()) {
        const lpoSnap = await lpoRef.get();
        if (lpoSnap.exists) {
          const lpoData = lpoSnap.data() || {};
          const updates: any = { updatedAt: FieldValue.serverTimestamp() };

          if (data.isParentLead || lpoData.createdParentLeadId === leadId || lpoData.linkedLeadId === leadId) {
            updates.createdParentLeadId = newNumericId;
            updates.linkedLeadId = newNumericId;
          }

          if (Array.isArray(lpoData.createdChildLeadIds)) {
            const updatedChildIds = lpoData.createdChildLeadIds.map((cId: string) => (cId === leadId ? newNumericId : cId));
            updates.createdChildLeadIds = updatedChildIds;
          }

          await lpoRef.update(updates).catch((e) => {
            console.warn(`Failed to update lpo_leads doc ${lpoId} during rekeying:`, e);
          });
        }
      }
    } catch (lpoErr) {
      console.warn(`Warning updating lpo_leads during rekeying for lead ${leadId}:`, lpoErr);
    }

    return {
      success: true,
      newDocId: newNumericId,
      message: `Lead successfully created in NetSuite (${newNumericId}) and document ID re-keyed.`,
    };
  } catch (error: any) {
    console.error(`Error during NetSuite re-keying for lead ${leadId}:`, error);

    const errorMsg = error.message || 'An unexpected error occurred during NetSuite re-keying.';

    await sourceRef.update({
      syncedWithNetSuite: false,
      netSuiteSyncStatus: 'failed',
      netSuiteSyncError: errorMsg,
      netSuiteSyncAttemptedAt: new Date().toISOString(),
      netSuiteSyncAttemptCount: FieldValue.increment(1),
    }).catch(() => {});

    return {
      success: false,
      error: errorMsg,
    };
  }
}

