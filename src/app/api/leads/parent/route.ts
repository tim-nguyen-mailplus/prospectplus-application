import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { canAssignToAm, selectAmWithOptionA, resolveAmWithBackup, getUserDisplayName, type AmCandidate } from '@/lib/leave-utils';
import { MULTISITE_ACCOUNT_MANAGER_UID, isMultisiteCampaign, isMultiSiteBucket } from '@/lib/constants';
import { resolveMultisiteAccountManagerAdmin } from '@/lib/multisite-server';

const db = getFirestore(adminApp);
const API_KEY = process.env.PROSPECTPLUS_API_KEY;

function unwrapValue(val: any): any {
  if (val && typeof val === 'object') {
    if ('stringValue' in val) return val.stringValue;
    if ('booleanValue' in val) return val.booleanValue;
    if ('integerValue' in val) return parseInt(val.integerValue, 10);
    if ('doubleValue' in val) return parseFloat(val.doubleValue);
    if ('arrayValue' in val) return val.arrayValue.values?.map((v: any) => unwrapValue(v)) || [];
    if ('mapValue' in val) {
      const result: any = {};
      for (const [k, v] of Object.entries(val.mapValue.fields || {})) {
        result[k] = unwrapValue(v);
      }
      return result;
    }
    return val;
  }
  return val;
}

export async function POST(req: NextRequest) {
  const apiKeyHeader = req.headers.get('x-api-key');

  if (!API_KEY || apiKeyHeader !== API_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const rawBody = await req.json();
    
    // Unwrap values
    const body: any = {};
    for (const [key, value] of Object.entries(rawBody)) {
      body[key] = unwrapValue(value);
    }

    const {
      leadId,
      companyName,
      customerPhone,
      customerServiceEmail,
      websiteUrl,
      industryCategory,
      address,
      address1,
      street,
      city,
      state,
      zip,
      latitude,
      longitude,
      contacts,
      inboundDetails,
      interestedIn,
      weeklyParcels
    } = body;

    if (!leadId) {
      return NextResponse.json({ error: 'leadId is required' }, { status: 400 });
    }

    if (!companyName) {
      return NextResponse.json({ error: 'companyName is required' }, { status: 400 });
    }

    // Check if leadId already exists
    const leadRef = db.collection('leads').doc(leadId);
    const leadSnap = await leadRef.get();
    if (leadSnap.exists) {
      return NextResponse.json({ error: `Lead with ID '${leadId}' already exists` }, { status: 409 });
    }

    // Support both flat fields and nested address object
    const finalZip = zip || address?.zip;
    const finalCity = city || address?.city;

    // --- Routing Logic: Franchisee & Account Manager ---
    let matchedFranchiseeIds: string[] = [];
    let matchedFranchiseeNames: string[] = [];
    let routingNote = '';
    
    if (finalZip && finalCity) {
      const zipTrimmed = finalZip.trim();
      const cityTrimmed = finalCity.trim().toUpperCase();
      
      const franchiseesRef = db.collection('franchisees');
      const franchiseesSnap = await franchiseesRef.get();
      
      franchiseesSnap.docs.forEach(docSnap => {
        const data = docSnap.data();
        const territories = data.territoryJson || [];
        const matches = territories.some((t: any) => t.post_code === zipTrimmed && (t.suburbs || '').toUpperCase() === cityTrimmed);
        if (matches) {
          matchedFranchiseeIds.push(data.internalId || docSnap.id);
          matchedFranchiseeNames.push(data.name || data.franchiseeName || docSnap.id);
        }
      });
    }

    let assignedFranchisee = 'MailPlus Pty Ltd'; // Fallback
    let assignedFranchiseeName = 'MailPlus Pty Ltd';
    let potentialFranchisees: string[] | undefined = undefined;
    let initialStatus = body.customerStatus || 'New';

    if (matchedFranchiseeIds.length === 1) {
      assignedFranchisee = matchedFranchiseeIds[0];
      assignedFranchiseeName = matchedFranchiseeNames[0];
      routingNote = `Routed to franchisee ${assignedFranchiseeName} based on territory match.`;
    } else if (matchedFranchiseeIds.length > 1) {
      potentialFranchisees = matchedFranchiseeIds;
      routingNote = `Multiple territories matched. Defaulted to MailPlus Pty Ltd.`;
    } else {
      initialStatus = 'Out of Territory';
      routingNote = `No territory matched. Defaulted to MailPlus Pty Ltd (Out of Territory).`;
    }

    const isMultisite = isMultisiteCampaign(body.campaign) || Boolean(body.parentLeadId) || isMultiSiteBucket(body.bucket);

    // Assign Account Manager
    let assignedAccountManager = isMultisite ? MULTISITE_ACCOUNT_MANAGER_UID : (body.accountManagerAssigned || null);
    let accountManagerName: string | null = null;
    let accountManagerCalendly: string | null = null;
    let accountManagerEmail: string | null = null;

    if (isMultisite) {
      const multisiteAm = await resolveMultisiteAccountManagerAdmin(db);
      assignedAccountManager = multisiteAm.uid;
      accountManagerName = multisiteAm.displayName;
      accountManagerCalendly = multisiteAm.calendlyLink;
      accountManagerEmail = multisiteAm.email;
    } else {
      try {
        const usersRef = db.collection('users');
        const allAmSnap = await usersRef.where('assignedRoles', 'array-contains-any', ['Account Manager', 'Account Managers']).get();
        const allAmCandidates: AmCandidate[] = allAmSnap.docs.map(docSnap => ({ id: docSnap.id, data: docSnap.data() as any }));
        const poolCandidates = allAmCandidates.filter(u =>
          Array.isArray(u.data.assignedRoles) && u.data.assignedRoles.includes('Account Manager')
        );

        if (!assignedAccountManager) {
          if (poolCandidates.length > 0) {
            const resolved = selectAmWithOptionA(poolCandidates, allAmCandidates);
            if (resolved) {
              assignedAccountManager = resolved.id;
              accountManagerName = getUserDisplayName(resolved.data) || 'Unknown';
              accountManagerCalendly = (resolved.data as any).calendlyLink || (resolved.data as any).calendly || null;
              accountManagerEmail = resolved.data.email || null;
              routingNote += resolved.usedBackup
                ? ` Assigned Backup Account Manager: ${accountManagerName} (covering for ${resolved.originalName}).`
                : ` Randomly assigned Account Manager: ${accountManagerName}.`;
            } else {
              routingNote += ` No active Account Managers found in system for assignment.`;
            }
          } else {
            routingNote += ` No Account Managers found in system for assignment.`;
          }
        } else {
          let targetCandidate = allAmCandidates.find(u => u.id === assignedAccountManager)
            || allAmCandidates.find(u => getUserDisplayName(u.data).toLowerCase() === String(assignedAccountManager).trim().toLowerCase());

          if (!targetCandidate) {
            const amDoc = await db.collection('users').doc(assignedAccountManager).get();
            if (amDoc.exists) {
              targetCandidate = { id: amDoc.id, data: amDoc.data() as any };
            } else {
              const nameSnap = await usersRef.where('displayName', '==', assignedAccountManager).limit(1).get();
              if (!nameSnap.empty) {
                targetCandidate = { id: nameSnap.docs[0].id, data: nameSnap.docs[0].data() as any };
              }
            }
          }

          if (targetCandidate) {
            const resolved = resolveAmWithBackup(targetCandidate, allAmCandidates)
              || selectAmWithOptionA(poolCandidates, allAmCandidates);
            if (resolved) {
              assignedAccountManager = resolved.id;
              accountManagerName = getUserDisplayName(resolved.data) || 'Unknown';
              accountManagerCalendly = (resolved.data as any).calendlyLink || (resolved.data as any).calendly || null;
              accountManagerEmail = resolved.data.email || null;
              if (resolved.usedBackup) {
                routingNote += ` Assigned Backup Account Manager: ${accountManagerName} (covering for ${resolved.originalName}).`;
              }
            } else {
              assignedAccountManager = targetCandidate.id;
              accountManagerName = getUserDisplayName(targetCandidate.data) || 'Unknown';
              accountManagerCalendly = (targetCandidate.data as any).calendlyLink || (targetCandidate.data as any).calendly || null;
              accountManagerEmail = targetCandidate.data.email || null;
            }
          } else {
            accountManagerName = assignedAccountManager;
          }
        }
      } catch (err) {
        console.warn('Failed to assign or fetch account manager', err);
        if (!accountManagerName && assignedAccountManager) accountManagerName = assignedAccountManager;
      }
    }

    // Build the lead data
    const leadData: any = {
      ...body,
      companyName: companyName || null,
      customerPhone: customerPhone || null,
      customerServiceEmail: customerServiceEmail || null,
      websiteUrl: websiteUrl || null,
      industryCategory: industryCategory || null,
      address1: address1 || address?.address1 || null,
      street: street || address?.street || null,
      city: city || address?.city || null,
      state: state || address?.state || null,
      zip: zip || address?.zip || null,
      latitude: latitude || address?.latitude || null,
      longitude: longitude || address?.longitude || null,
      status: initialStatus,
      customerStatus: body.customerStatus || 'New',
      franchisee: assignedFranchisee,
      franchiseeName: assignedFranchiseeName,
      ...(potentialFranchisees && { potentialFranchisees }),
      accountManagerAssigned: isMultisite ? (accountManagerName || MULTISITE_ACCOUNT_MANAGER_UID) : (accountManagerName || assignedAccountManager || undefined),
      salesRepAssigned: isMultisite ? (accountManagerName || MULTISITE_ACCOUNT_MANAGER_UID) : (body.salesRepAssigned || undefined),
      accountManagerUid: isMultisite ? (assignedAccountManager || MULTISITE_ACCOUNT_MANAGER_UID) : (assignedAccountManager || undefined),
      assignedTo: isMultisite ? (assignedAccountManager || MULTISITE_ACCOUNT_MANAGER_UID) : undefined,
      bucket: isMultisite ? 'multisite' : (body.bucket || 'inbound'),
      dateLeadEntered: new Date().toISOString(),
      createdAt: FieldValue.serverTimestamp(),
      syncedWithNetSuite: false,
      discoveryData: {
        interestedIn: interestedIn || null,
        weeklyParcels: weeklyParcels || null,
      },
      inboundDetails: {
        ...inboundDetails,
        submittedAt: inboundDetails?.submittedAt || new Date().toISOString()
      }
    };

    // Remove temporary/special parameters
    delete leadData.leadId;
    delete leadData.contacts;
    delete leadData.address;

    // Save lead document with the provided ID
    await leadRef.set(leadData);

    // Automatically convert/create Parent Signed Customer in 'companies' collection
    const companyRef = db.collection('companies').doc(leadId);
    await companyRef.set({
      id: leadId,
      companyName: companyName || 'Parent Corporate Account',
      customerStatus: 'Signed Customer',
      status: 'Signed Customer',
      isParent: true,
      accountType: 'parent',
      prospectPlusId: leadId,
      accountManagerAssigned: isMultisite ? (accountManagerName || MULTISITE_ACCOUNT_MANAGER_UID) : (accountManagerName || assignedAccountManager || 'MultiSite Account Manager'),
      franchisee: assignedFranchisee || 'MailPlus Pty Ltd',
      franchiseeName: assignedFranchiseeName || 'MailPlus Pty Ltd',
      address: {
        street: street || address1 || '',
        city: city || '',
        state: state || '',
        zip: zip || ''
      },
      updatedAt: new Date().toISOString(),
      createdAt: FieldValue.serverTimestamp()
    }, { merge: true });

    // Save contacts if provided
    if (contacts && Array.isArray(contacts)) {
      const contactsSubRef = db.collection('leads').doc(leadId).collection('contacts');
      for (const contact of contacts) {
        if (contact.name) {
          await contactsSubRef.add({
            ...contact,
            createdAt: new Date().toISOString()
          });
        }
      }
    }

    // Log activity
    const activityRef = db.collection('leads').doc(leadId).collection('activity');
    await activityRef.add({
      type: 'Update',
      date: new Date().toISOString(),
      notes: `Parent lead created via external API with ID '${leadId}' and automatically registered as Parent Signed Customer in companies collection. ${routingNote}`,
      author: 'System'
    });

    return NextResponse.json({
      success: true,
      leadId,
      lead: leadData
    });
  } catch (error: any) {
    console.error('Error creating parent lead:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
