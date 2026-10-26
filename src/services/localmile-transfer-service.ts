import { getLocalMilePlusDb } from '@/lib/localmile-db';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';

export interface PriorAccountCandidate {
  leadId: string;
  companyName: string;
  customerEntityId?: string;
  franchisee?: string;
  franchisee_id?: string;
  address?: string;
  status?: string;
  customerStatus?: string;
  localMileCompanyExists: boolean;
  localMileStatus?: string;
  trialCreditsBalance?: number;
  users: Array<{ id: string; name: string; email: string; status: string }>;
  jobsCount?: number;
}

export interface TransferLocalMileAccountOptions {
  targetId: string;
  sourceId: string;
  staffName?: string;
  carryOverTrialBalance?: boolean;
  grantTrials?: number;
  transferAddressBook?: boolean;
}

export interface TransferLocalMileAccountResult {
  success: boolean;
  targetId: string;
  sourceId: string;
  sourceCompanyName?: string;
  targetCompanyName?: string;
  targetFranchisee?: string;
  migratedUsersCount: number;
  migratedAddressesCount: number;
  message: string;
}

/**
 * Searches for prior accounts across ProspectPlus and LocalMile Plus
 * using doc ID, NetSuite customerEntityId, company name, or searchKeywords.
 */
export async function searchPriorAccounts(
  term: string,
  excludeId?: string
): Promise<PriorAccountCandidate[]> {
  const cleanTerm = String(term || '').trim();
  if (!cleanTerm || cleanTerm.length < 2) return [];

  const adminDb = getFirestore(adminApp);
  const lmDb = getLocalMilePlusDb();
  const termUpper = cleanTerm.toUpperCase();
  const termLower = cleanTerm.toLowerCase();

  const foundDocsMap = new Map<string, FirebaseFirestore.DocumentData>();

  // 1. Direct doc check in leads and companies
  const [directLead, directComp] = await Promise.all([
    adminDb.collection('leads').doc(cleanTerm).get().catch(() => null),
    adminDb.collection('companies').doc(cleanTerm).get().catch(() => null),
  ]);
  if (directLead && directLead.exists) foundDocsMap.set(directLead.id, { id: directLead.id, ...directLead.data() });
  if (directComp && directComp.exists) foundDocsMap.set(directComp.id, { id: directComp.id, ...directComp.data() });

  // 2. Query by customerEntityId / entityId / accountNumber in leads
  const [qEntityLead, qEntityComp] = await Promise.all([
    adminDb.collection('leads').where('customerEntityId', '==', termUpper).limit(5).get().catch(() => null),
    adminDb.collection('companies').where('customerEntityId', '==', termUpper).limit(5).get().catch(() => null),
  ]);
  qEntityLead?.forEach((d) => foundDocsMap.set(d.id, { id: d.id, ...d.data() }));
  qEntityComp?.forEach((d) => foundDocsMap.set(d.id, { id: d.id, ...d.data() }));

  // 3. Search keywords in leads and companies
  const [qKeyLead, qKeyComp] = await Promise.all([
    adminDb.collection('leads').where('searchKeywords', 'array-contains', termLower).limit(5).get().catch(() => null),
    adminDb.collection('companies').where('searchKeywords', 'array-contains', termLower).limit(5).get().catch(() => null),
  ]);
  qKeyLead?.forEach((d) => foundDocsMap.set(d.id, { id: d.id, ...d.data() }));
  qKeyComp?.forEach((d) => foundDocsMap.set(d.id, { id: d.id, ...d.data() }));

  // 4. Also check direct LocalMile company doc
  const lmCompDoc = await lmDb.collection('companies').doc(cleanTerm).get().catch(() => null);
  if (lmCompDoc && lmCompDoc.exists && !foundDocsMap.has(lmCompDoc.id)) {
    const lmData = lmCompDoc.data() || {};
    foundDocsMap.set(lmCompDoc.id, {
      id: lmCompDoc.id,
      companyName: lmData.companyName || lmData.name || cleanTerm,
      franchisee: lmData.franchiseeName,
      customerEntityId: lmData.customerEntityId,
      customerEmail: lmData.customerEmail,
      street: lmData.street,
      city: lmData.city,
      state: lmData.state,
      zip: lmData.zip,
    });
  }

  const results: PriorAccountCandidate[] = [];

  for (const [id, data] of foundDocsMap.entries()) {
    if (excludeId && String(id).trim() === String(excludeId).trim()) continue;

    // Check LocalMile status
    let localMileCompanyExists = false;
    let localMileStatus: string | undefined;
    let trialCreditsBalance: number | undefined;
    const users: Array<{ id: string; name: string; email: string; status: string }> = [];
    let jobsCount = typeof data.jobCount === 'number' ? data.jobCount : 0;

    try {
      const lmDoc = await lmDb.collection('companies').doc(id).get().catch(() => null);
      if (lmDoc && lmDoc.exists) {
        localMileCompanyExists = true;
        const ld = lmDoc.data() || {};
        localMileStatus = ld.status || (ld.cancelled ? 'cancelled' : 'active');
        trialCreditsBalance = ld.trial_credits_balance;
      }

      // Check users
      const [uSnap1, uSnap2] = await Promise.all([
        lmDb.collection('users').where('companyId', '==', id).get().catch(() => null),
        lmDb.collection('users').where('customer_id', '==', id).get().catch(() => null),
      ]);
      const userMap = new Map<string, any>();
      uSnap1?.forEach((d) => userMap.set(d.id, d.data()));
      uSnap2?.forEach((d) => userMap.set(d.id, d.data()));

      for (const [uid, ud] of userMap.entries()) {
        users.push({
          id: uid,
          name: ud.name || `${ud.first_name || ''} ${ud.last_name || ''}`.trim() || 'User',
          email: ud.email || '',
          status: ud.status || (ud.disabled ? 'Disabled' : 'Active'),
        });
      }

      // Jobs count if not on lead
      if (!jobsCount) {
        const jSnap = await lmDb.collection('jobs').where('customer_id', '==', id).limit(50).get().catch(() => null);
        jobsCount = jSnap?.size || 0;
      }
    } catch (lmErr) {
      console.warn(`[searchPriorAccounts] Warning checking LM for ${id}:`, lmErr);
    }

    const addrStr = data.street
      ? `${data.street}, ${data.city || ''} ${data.state || ''} ${data.zip || ''}`.trim()
      : typeof data.address === 'object' && data.address?.street
      ? `${data.address.street}, ${data.address.city || ''} ${data.address.state || ''} ${data.address.zip || ''}`.trim()
      : typeof data.postalAddress === 'object' && data.postalAddress?.street
      ? `${data.postalAddress.street}, ${data.postalAddress.city || ''} ${data.postalAddress.state || ''}`.trim()
      : '';

    results.push({
      leadId: id,
      companyName: data.companyName || data.name || 'Unknown',
      customerEntityId: data.customerEntityId,
      franchisee: data.franchisee,
      franchisee_id: data.franchisee_id,
      address: addrStr,
      status: data.status,
      customerStatus: data.customerStatus,
      localMileCompanyExists,
      localMileStatus,
      trialCreditsBalance,
      users,
      jobsCount,
    });
  }

  return results;
}

/**
 * Transfers and re-assigns a customer's LocalMile configuration, user logins,
 * and delivery address book from an old prior account to a new target account
 * (e.g. following customer business relocation across franchise territories).
 */
export async function transferLocalMileAccount(
  options: TransferLocalMileAccountOptions
): Promise<TransferLocalMileAccountResult> {
  const {
    targetId: rawTargetId,
    sourceId: rawSourceId,
    staffName = 'System (Account Relocation)',
    carryOverTrialBalance = true,
    grantTrials = 0,
    transferAddressBook = true,
  } = options;

  const targetId = String(rawTargetId || '').trim();
  const sourceId = String(rawSourceId || '').trim();

  if (!targetId || !sourceId) {
    throw new Error('Both targetId and sourceId are required for LocalMile account transfer.');
  }
  if (targetId === sourceId) {
    throw new Error('Target and source account IDs cannot be the same.');
  }

  const adminDb = getFirestore(adminApp);
  const lmDb = getLocalMilePlusDb();
  const nowIso = new Date().toISOString();

  // 1. Fetch Target Lead & Company from ProspectPlus
  const [targetLeadDoc, targetCompDoc] = await Promise.all([
    adminDb.collection('leads').doc(targetId).get(),
    adminDb.collection('companies').doc(targetId).get(),
  ]);

  if (!targetLeadDoc.exists && !targetCompDoc.exists) {
    throw new Error(`Target account #${targetId} was not found in ProspectPlus.`);
  }

  const targetLeadData = targetLeadDoc.exists ? targetLeadDoc.data() || {} : {};
  const targetCompData = targetCompDoc.exists ? targetCompDoc.data() || {} : {};
  const targetCompanyName = targetLeadData.companyName || targetCompData.companyName || 'Target Company';
  const targetFranchiseeName = targetLeadData.franchisee || targetCompData.franchisee || 'Unknown Franchisee';
  const targetFranchiseeId = String(targetLeadData.franchisee_id || targetCompData.franchisee_id || '');

  // 2. Fetch Source Lead & Company from ProspectPlus & LocalMile
  const [sourceLeadDoc, sourceCompDoc, sourceLmDoc] = await Promise.all([
    adminDb.collection('leads').doc(sourceId).get(),
    adminDb.collection('companies').doc(sourceId).get(),
    lmDb.collection('companies').doc(sourceId).get().catch(() => null),
  ]);

  const sourceLeadData = sourceLeadDoc.exists ? sourceLeadDoc.data() || {} : {};
  const sourceCompData = sourceCompDoc.exists ? sourceCompDoc.data() || {} : {};
  const sourceLmCompData = sourceLmDoc && sourceLmDoc.exists ? sourceLmDoc.data() || {} : {};
  const sourceCompanyName = sourceLmCompData.companyName || sourceLeadData.companyName || sourceCompData.companyName || sourceId;

  // 3. Fetch Target Franchisee Profile from ProspectPlus
  let targetFranchiseeData: FirebaseFirestore.DocumentData | null = null;
  if (targetFranchiseeId) {
    const fDoc = await adminDb.collection('franchisees').doc(targetFranchiseeId).get().catch(() => null);
    if (fDoc && fDoc.exists) targetFranchiseeData = fDoc.data() || null;
  }
  if (!targetFranchiseeData && targetFranchiseeName) {
    const fSnap = await adminDb.collection('franchisees').where('name', '==', targetFranchiseeName).limit(1).get().catch(() => null);
    if (fSnap && !fSnap.empty) targetFranchiseeData = fSnap.docs[0].data() || null;
  }

  // Format territory suburbs from franchisee profile
  const territorySuburbs: string[] = [];
  if (targetFranchiseeData && Array.isArray(targetFranchiseeData.suburbs)) {
    for (const item of targetFranchiseeData.suburbs) {
      if (typeof item === 'string') territorySuburbs.push(item);
      else if (item && item.suburbs && item.post_code) {
        territorySuburbs.push(`${item.suburbs.toUpperCase()}, ${item.state || targetLeadData.state || 'AU'} ${item.post_code}`);
      }
    }
  }

  // 4. Determine Lodgement Points / AusPost Hub
  let apName = sourceLmCompData.apName || '';
  let apStreet = sourceLmCompData.apStreet || '';
  let apSuburb = sourceLmCompData.apSuburb || '';
  let apState = sourceLmCompData.apState || targetLeadData.state || 'QLD';
  let apPostcode = sourceLmCompData.apPostcode || targetLeadData.zip || '';
  let apLatitude = sourceLmCompData.apLatitude || '-26.6667';
  let apLongitude = sourceLmCompData.apLongitude || '153.0833';

  // Check if franchisee has starTrackLodgementPoints JSON
  if (targetFranchiseeData?.starTrackLodgementPoints) {
    try {
      const parsedPoints = JSON.parse(targetFranchiseeData.starTrackLodgementPoints);
      const pointsList = parsedPoints.data || [];
      if (pointsList.length > 0) {
        const primary = pointsList[0];
        apName = primary.ncl_name || apName;
        apStreet = primary.ncl_address || apStreet;
      }
    } catch {
      // ignore parse error
    }
  }

  // Resolve trial balance
  let resolvedTrialBalance = 0;
  if (carryOverTrialBalance) {
    if (typeof sourceLmCompData.trial_credits_balance === 'number') {
      resolvedTrialBalance = sourceLmCompData.trial_credits_balance;
    } else if (typeof sourceLeadData.localMileTrialsRemaining === 'number') {
      resolvedTrialBalance = sourceLeadData.localMileTrialsRemaining;
    }
  } else if (grantTrials > 0) {
    resolvedTrialBalance = grantTrials;
  }

  // Rates
  const pmpoRate = targetLeadData.pmpoRate
    ? String(targetLeadData.pmpoRate)
    : targetLeadData.rate
    ? String(targetLeadData.rate)
    : sourceLmCompData.servicePMPORate || '15';

  // 5. Create / Update Target Company Document in LocalMile Plus
  const targetStreet = targetLeadData.street || targetLeadData.address?.street || targetCompData.street || sourceLmCompData.street || '';
  const targetCity = targetLeadData.city || targetLeadData.address?.city || targetCompData.city || sourceLmCompData.city || '';
  const targetState = targetLeadData.state || targetLeadData.address?.state || targetCompData.state || sourceLmCompData.state || '';
  const targetZip = targetLeadData.zip || targetLeadData.address?.zip || targetCompData.zip || sourceLmCompData.zip || '';
  const targetAddress1 = targetLeadData.address1 || targetCompData.address1 || '';
  const targetCustomerEmail = targetLeadData.customerEmail || targetCompData.customerEmail || sourceLmCompData.customerEmail || '';
  const targetCustomerPhone = targetLeadData.customerPhone || targetCompData.customerPhone || sourceLmCompData.customerPhone || '';
  const targetCustomerEntityId = targetLeadData.customerEntityId || targetCompData.customerEntityId || '';

  const newTargetPayload: Record<string, any> = {
    ...sourceLmCompData,
    companyId: targetId,
    customerEntityId: targetCustomerEntityId || sourceLmCompData.customerEntityId || '',
    companyName: targetCompanyName,
    street: targetStreet,
    city: targetCity,
    state: targetState,
    zip: targetZip,
    address1: targetAddress1,
    customerEmail: targetCustomerEmail,
    customerServiceEmail: targetLeadData.customerServiceEmail || targetCustomerEmail,
    customerPhone: targetCustomerPhone,
    franchisee: targetFranchiseeId || targetFranchiseeData?.internalId || targetFranchiseeName,
    franchiseeId: targetFranchiseeId || targetFranchiseeData?.internalId || '',
    franchiseeName: targetFranchiseeName,
    franchiseeEmail: targetFranchiseeData?.email || '',
    franchiseeMobile: targetFranchiseeData?.mobile || '',
    franchiseeContact: targetFranchiseeData?.contactName || targetFranchiseeName,
    franchiseeTerritoryJSON: territorySuburbs.length > 0 ? territorySuburbs : (sourceLmCompData.franchiseeTerritoryJSON || []),
    apName: apName || `${targetFranchiseeName.toUpperCase()} HUB`,
    apStreet: apStreet || targetStreet,
    apSuburb: apSuburb || targetCity,
    apState: apState,
    apPostcode: apPostcode,
    apLatitude: apLatitude,
    apLongitude: apLongitude,
    status: 'active',
    cancelled: false,
    trial_credits_balance: resolvedTrialBalance,
    serviceTrialRate: '0',
    servicePMPORate: pmpoRate,
    extraWeightCharges: sourceLmCompData.extraWeightCharges || '3.50',
    migratedFromCompanyId: sourceId,
    migratedAt: nowIso,
    updatedAt: nowIso,
  };

  delete newTargetPayload.deactivatedAt;

  console.log(`[LocalMile Transfer] Writing target company doc ${targetId}...`);
  await lmDb.collection('companies').doc(targetId).set(newTargetPayload, { merge: true });

  // 6. Transfer / Re-assign LocalMile Users
  let migratedUsersCount = 0;
  try {
    const [uSnap1, uSnap2] = await Promise.all([
      lmDb.collection('users').where('companyId', '==', sourceId).get().catch(() => null),
      lmDb.collection('users').where('customer_id', '==', sourceId).get().catch(() => null),
    ]);

    const usersMap = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    (uSnap1?.docs || []).forEach((d) => usersMap.set(d.id, d));
    (uSnap2?.docs || []).forEach((d) => usersMap.set(d.id, d));

    // Also check if any target lead contact emails have an existing user in LocalMile
    const targetContactsSnap = await adminDb.collection('leads').doc(targetId).collection('contacts').get().catch(() => null);
    if (targetContactsSnap && !targetContactsSnap.empty) {
      for (const cDoc of targetContactsSnap.docs) {
        const cEmail = String(cDoc.data()?.email || '').trim().toLowerCase();
        if (cEmail && cEmail.includes('@')) {
          const uByEmail = await lmDb.collection('users').where('email', '==', cEmail).get().catch(() => null);
          uByEmail?.docs.forEach((d) => usersMap.set(d.id, d));
        }
      }
    }

    for (const userDoc of usersMap.values()) {
      await userDoc.ref.update({
        companyId: targetId,
        customer_id: targetId,
        status: 'Active',
        disabled: false,
        migratedFromCompanyId: sourceId,
        updatedAt: nowIso,
      });
      migratedUsersCount++;
    }
  } catch (uErr) {
    console.warn(`[LocalMile Transfer] Warning re-assigning users:`, uErr);
  }

  // 7. Transfer Address Book Subcollection (if present and requested)
  let migratedAddressesCount = 0;
  if (transferAddressBook && sourceLmDoc && sourceLmDoc.exists) {
    try {
      const addrCol = lmDb.collection('companies').doc(sourceId).collection('address_book');
      const addrSnap = await addrCol.get().catch(() => null);
      if (addrSnap && !addrSnap.empty) {
        for (const aDoc of addrSnap.docs) {
          const aData = aDoc.data() || {};
          await lmDb.collection('companies').doc(targetId).collection('address_book').doc(aDoc.id).set({
            ...aData,
            companyId: targetId,
            migratedFromCompanyId: sourceId,
            updatedAt: nowIso,
          }, { merge: true });
          migratedAddressesCount++;
        }
      }
    } catch (addrErr) {
      console.warn(`[LocalMile Transfer] Warning transferring address book:`, addrErr);
    }
  }

  // 8. Mark Old Company Doc in LocalMile as relocated
  if (sourceLmDoc && sourceLmDoc.exists) {
    try {
      await lmDb.collection('companies').doc(sourceId).update({
        status: 'relocated',
        cancelled: true,
        relocatedToCompanyId: targetId,
        updatedAt: nowIso,
      });
    } catch (oldErr) {
      console.warn(`[LocalMile Transfer] Warning marking old company as relocated:`, oldErr);
    }
  }

  // 9. Update ProspectPlus Lead & Contacts
  try {
    const contactsSnap = await adminDb.collection('leads').doc(targetId).collection('contacts').get().catch(() => null);
    if (contactsSnap && !contactsSnap.empty) {
      for (const cDoc of contactsSnap.docs) {
        await cDoc.ref.update({
          accessToLocalMile: 'yes',
          localMilePlusAuthLink: 'https://localmile.plus',
          securityCode: 'Active',
          updatedAt: nowIso,
        });
      }
    }

    const leadUpdates: Record<string, any> = {
      localMileTermsAccepted: true,
      hasCreatedJob: true,
      localMileTrialsRemaining: resolvedTrialBalance,
      migratedFromLeadId: sourceId,
      updatedAt: nowIso,
    };
    if (targetLeadDoc.exists) {
      await adminDb.collection('leads').doc(targetId).update(leadUpdates);
    }
    if (targetCompDoc.exists) {
      await adminDb.collection('companies').doc(targetId).update(leadUpdates);
    }
  } catch (ppErr) {
    console.warn(`[LocalMile Transfer] Warning updating ProspectPlus contacts/lead:`, ppErr);
  }

  // 10. Audit Activity Logging on Both Accounts
  try {
    const targetActivity = {
      type: 'Update',
      date: nowIso,
      notes: `LocalMile account relocated & linked from prior account ${sourceCompanyName} (#${sourceId}). Transferred ${migratedUsersCount} user(s) and ${migratedAddressesCount} address book record(s) to ${targetFranchiseeName}. Handled by: ${staffName}.`,
      author: staffName,
      source: 'localmile_account_transfer',
    };
    if (targetLeadDoc.exists) {
      await adminDb.collection('leads').doc(targetId).collection('activity').add(targetActivity);
    }
    if (targetCompDoc.exists) {
      await adminDb.collection('companies').doc(targetId).collection('activity').add(targetActivity);
    }

    const sourceActivity = {
      type: 'Update',
      date: nowIso,
      notes: `LocalMile account transferred to ${targetCompanyName} under ${targetFranchiseeName} (#${targetId}) following business relocation. Handled by: ${staffName}.`,
      author: staffName,
      source: 'localmile_account_transfer',
    };
    if (sourceLeadDoc.exists) {
      await adminDb.collection('leads').doc(sourceId).collection('activity').add(sourceActivity);
    }
    if (sourceCompDoc.exists) {
      await adminDb.collection('companies').doc(sourceId).collection('activity').add(sourceActivity);
    }
  } catch (logErr) {
    console.warn(`[LocalMile Transfer] Warning logging audit activities:`, logErr);
  }

  return {
    success: true,
    targetId,
    sourceId,
    sourceCompanyName,
    targetCompanyName,
    targetFranchisee: targetFranchiseeName,
    migratedUsersCount,
    migratedAddressesCount,
    message: `Successfully transferred LocalMile login and configuration from #${sourceId} to #${targetId} (${targetFranchiseeName}).`,
  };
}
