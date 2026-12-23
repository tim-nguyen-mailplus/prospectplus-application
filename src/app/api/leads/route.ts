import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { sendNewLeadToNetSuite } from '@/services/netsuite';
import * as crypto from 'crypto';
import { canAssignToAm, selectAmWithOptionA, resolveAmWithBackup, getUserDisplayName, type AmCandidate } from '@/lib/leave-utils';
import { evaluateDuplicateScore, extractCoreBrandName } from '@/lib/duplicate-detector';
import { generateRandomAlphanumeric } from '@/lib/prospect-plus-id';
import { MULTISITE_ACCOUNT_MANAGER_UID, isMultisiteCampaign, isMultiSiteBucket } from '@/lib/constants';
import { resolveMultisiteAccountManagerAdmin } from '@/lib/multisite-server';

const API_KEY = process.env.PROSPECTPLUS_API_KEY;

async function generateUniqueProspectPlusId(db: FirebaseFirestore.Firestore): Promise<string> {
  let unique = false;
  let candidate = '';
  let attempts = 0;
  while (!unique && attempts < 20) {
    attempts++;
    candidate = `MP${generateRandomAlphanumeric(6)}`;
    const leadsSnap = await db.collection('leads').where('prospectPlusId', '==', candidate).limit(1).get();
    if (!leadsSnap.empty) continue;
    const companiesSnap = await db.collection('companies').where('prospectPlusId', '==', candidate).limit(1).get();
    if (!companiesSnap.empty) continue;
    unique = true;
  }
  return candidate;
}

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
    // If it's just a regular object, keep it (might be the address or inboundDetails)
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
    
    // Unwrap all values in the body
    const body: any = {};
    for (const [key, value] of Object.entries(rawBody)) {
      body[key] = unwrapValue(value);
    }

    const {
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
      weeklyParcels,
      isFiveFreeCollections,
      lpoLeadId,
      lpo_lead_id,
      selectedServiceOption,
      pageUrl,
      sourcePageUrl,
      url,
      attribution,
      utmSource,
      utmMedium,
      utmCampaign,
      utmContent,
      utmTerm,
      adClickId,
      channel,
      posthogDistinctId,
      posthogSessionId,
      posthogSessionUrl,
      referrer
    } = body;

    const finalPageUrl = body.inboundPageUrl || pageUrl || sourcePageUrl || url || inboundDetails?.landingPage || attribution?.landingPage || null;

    // Process & sanitize Marketing Attribution
    const finalUtmSource = attribution?.utmSource || utmSource || inboundDetails?.utmSource || null;
    const finalUtmMedium = attribution?.utmMedium || utmMedium || inboundDetails?.utmMedium || null;
    const finalUtmCampaign = attribution?.utmCampaign || utmCampaign || inboundDetails?.utmCampaign || (body.campaign && body.campaign !== 'Outbound' ? body.campaign : null) || null;
    const finalUtmContent = attribution?.utmContent || utmContent || inboundDetails?.utmContent || null;
    const finalUtmTerm = attribution?.utmTerm || utmTerm || inboundDetails?.utmTerm || null;
    const finalAdClickId = attribution?.adClickId || adClickId || inboundDetails?.adClickId || null;
    const finalReferrer = attribution?.referrer || referrer || inboundDetails?.referrer || null;
    const finalPhDistinctId = attribution?.posthogDistinctId || posthogDistinctId || inboundDetails?.posthogDistinctId || null;
    const finalPhSessionId = attribution?.posthogSessionId || posthogSessionId || inboundDetails?.posthogSessionId || null;

    let finalPhSessionUrl = attribution?.posthogSessionUrl || posthogSessionUrl || inboundDetails?.posthogSessionUrl || null;
    if (!finalPhSessionUrl && finalPhSessionId) {
      finalPhSessionUrl = `https://us.posthog.com/project/108577/replay/${finalPhSessionId}`;
    }

    let finalChannel = attribution?.channel || channel || inboundDetails?.channel || null;
    if (!finalChannel) {
      if (finalAdClickId?.startsWith('fb') || (finalUtmSource && /facebook|instagram|meta|fb|ig/i.test(finalUtmSource))) {
        finalChannel = 'Meta Ads (Facebook/Instagram)';
      } else if (finalAdClickId?.startsWith('g') || (finalUtmSource && /google/i.test(finalUtmSource))) {
        finalChannel = 'Google Search / Display Ads';
      } else if (finalUtmSource && /linkedin/i.test(finalUtmSource)) {
        finalChannel = 'LinkedIn Ads';
      } else if (finalUtmSource) {
        finalChannel = `${finalUtmSource.charAt(0).toUpperCase() + finalUtmSource.slice(1)} Campaign`;
      } else if (finalReferrer) {
        finalChannel = `Referral (${finalReferrer})`;
      } else {
        finalChannel = 'Direct / Organic';
      }
    }

    const mergedAttribution = {
      utmSource: finalUtmSource,
      utmMedium: finalUtmMedium,
      utmCampaign: finalUtmCampaign,
      utmContent: finalUtmContent,
      utmTerm: finalUtmTerm,
      adClickId: finalAdClickId,
      channel: finalChannel,
      referrer: finalReferrer,
      landingPage: finalPageUrl,
      posthogDistinctId: finalPhDistinctId,
      posthogSessionId: finalPhSessionId,
      posthogSessionUrl: finalPhSessionUrl,
    };

    // Support both flat fields and nested address object
    const finalZip = zip || address?.zip;
    const finalCity = city || address?.city;

    if (!companyName) {
      return NextResponse.json({ error: 'companyName is required' }, { status: 400 });
    }

    const db = getFirestore(adminApp);

    // --- Routing Logic: Franchisee & Account Manager ---
    let matchedFranchiseeIds: string[] = [];
    let matchedFranchiseeNames: string[] = [];
    let routingNote = '';
    
    if (finalZip && finalCity) {
      const zipTrimmed = finalZip.trim();
      const cityTrimmed = finalCity.trim().toUpperCase();
      
      const franchiseesSnap = await db.collection('franchisees').get();
      
      franchiseesSnap.forEach(doc => {
        const data = doc.data();
        const territories = data.territoryJson || [];
        const matches = territories.some((t: any) => t.post_code === zipTrimmed && (t.suburbs || '').toUpperCase() === cityTrimmed);
        if (matches) {
          matchedFranchiseeIds.push(data.internalId || doc.id);
          matchedFranchiseeNames.push(data.name || data.franchiseeName || doc.id);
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

    const isMultisiteBucketAssigned = isMultiSiteBucket(body.bucket);
    const isMultisite = isMultisiteCampaign(body.campaign) || Boolean(body.parentLeadId) || Boolean(body.parentProspectPlusId) || isMultisiteBucketAssigned;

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
        const allAmCandidates: AmCandidate[] = allAmSnap.docs.map(doc => ({ id: doc.id, data: doc.data() as any }));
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
          // Try to match provided AM by UID first, then by displayName/full name
          let targetCandidate = allAmCandidates.find(u => u.id === assignedAccountManager)
            || allAmCandidates.find(u => getUserDisplayName(u.data).toLowerCase() === String(assignedAccountManager).trim().toLowerCase());

          if (!targetCandidate) {
            const amDoc = await usersRef.doc(assignedAccountManager).get();
            if (amDoc.exists && amDoc.data()) {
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
            // Unrecognized name/ID, just keep it as is
            accountManagerName = assignedAccountManager;
          }
        }
      } catch (err) {
        console.warn('Failed to assign or fetch account manager', err);
        if (!accountManagerName && assignedAccountManager) accountManagerName = assignedAccountManager;
      }
    }
    // ---------------------------------------------------

    const rawSource = body.customerSource || body.source || body.leadSource || '';
    const isWebsiteSource = typeof rawSource === 'string' && rawSource.trim().toLowerCase().includes('website');
    const resolvedCampaign = (body.campaign && String(body.campaign).trim().toLowerCase() !== 'outbound')
      ? body.campaign
      : (body.customerCampaign && String(body.customerCampaign).trim().toLowerCase() !== 'outbound')
        ? body.customerCampaign
        : 'Inbound';

    const isLpoLeadDetected = body.bucket === 'lpo_network' || body.bucket === 'LPO Network' || lpoLeadId || lpo_lead_id || body.isLpoLead || /(\bLPO\b|Post Office)/i.test(companyName || '');

    // Prepare lead data
    const prospectPlusId = await generateUniqueProspectPlusId(db);
    const leadData: any = {
      ...body,
      campaign: resolvedCampaign,
      customerCampaign: resolvedCampaign,
      prospectPlusId,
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
      accountManagerAssigned: (isMultisite ? (accountManagerName || MULTISITE_ACCOUNT_MANAGER_UID) : (isLpoLeadDetected ? "Kerry O'Neill" : (accountManagerName || assignedAccountManager || undefined))),
      salesRepAssigned: isMultisite ? (accountManagerName || MULTISITE_ACCOUNT_MANAGER_UID) : (body.salesRepAssigned || undefined),
      ...(isMultisite && assignedAccountManager ? { accountManagerUid: assignedAccountManager, assignedTo: assignedAccountManager } : {}),
      bucket: isMultisiteBucketAssigned ? 'multisite' : (isMultisite ? 'account_manager' : (isLpoLeadDetected ? 'lpo_network' : (body.bucket || 'inbound'))),
      originalBucket: isWebsiteSource ? 'inbound' : (body.originalBucket || undefined),
      fieldSales: body.fieldSales === true || body.fieldSales === 'true',
      dateLeadEntered: new Date().toISOString(),
      createdAt: FieldValue.serverTimestamp(),
      syncedWithNetSuite: false,
      lpoLeadId: lpoLeadId || lpo_lead_id || null,
      selectedServiceOption: selectedServiceOption || null,
      inboundPageUrl: finalPageUrl,
      pageUrl: finalPageUrl,
      attribution: mergedAttribution,
      marketingChannel: finalChannel,
      posthogSessionUrl: finalPhSessionUrl,
      discoveryData: {
        interestedIn: interestedIn || null,
        weeklyParcels: weeklyParcels || null,
      },
      inboundDetails: {
        ...inboundDetails,
        ...mergedAttribution,
        pageUrl: finalPageUrl,
        submittedAt: inboundDetails?.submittedAt || new Date().toISOString()
      }
    };

    // Remove fields that should not be in the root or are handled specifically
    delete leadData.contacts;
    delete leadData.address;

    // Check for potential duplicate leads & existing customers using multi-tiered matching criteria
    const coreBrand = extractCoreBrandName(companyName);
    const checkedCandidateIds = new Set<string>();

    const exactLeadsPromise = db.collection('leads').where('companyName', '==', companyName).limit(10).get();
    let prefixLeadsPromise = Promise.resolve({ docs: [] } as any);
    if (coreBrand && coreBrand.length >= 3) {
      const coreUpper = coreBrand.charAt(0).toUpperCase() + coreBrand.slice(1);
      prefixLeadsPromise = db.collection('leads')
        .where('companyName', '>=', coreUpper)
        .where('companyName', '<=', coreUpper + '\uf8ff')
        .limit(10)
        .get();
    }
    const companiesSnapPromise = db.collection('companies').where('companyName', '==', companyName).limit(5).get();

    const [exactSnap, prefixSnap, companiesSnap] = await Promise.all([
      exactLeadsPromise,
      prefixLeadsPromise,
      companiesSnapPromise
    ]);
    
    let isDuplicate = false;
    let isExistingCustomerMatch = false;
    let matchingCustomerId: string | null = null;
    const similarLeads: string[] = [];
    let topConfidence: 'High' | 'Medium' | 'Low' | 'None' = 'None';
    let topReasons: string[] = [];
    let topScore = 0;

    const allCandidateDocs = [...exactSnap.docs, ...prefixSnap.docs];
    for (const docSnap of allCandidateDocs) {
      if (checkedCandidateIds.has(docSnap.id)) continue;
      checkedCandidateIds.add(docSnap.id);
      const candidateLead = { id: docSnap.id, ...docSnap.data() };
      const evalResult = evaluateDuplicateScore(leadData, candidateLead);
      if (evalResult.isMatch) {
        isDuplicate = true;
        similarLeads.push(docSnap.id);
        if (evalResult.score > topScore) {
          topScore = evalResult.score;
          topConfidence = evalResult.confidence;
          topReasons = evalResult.matchedCriteria;
        }
      }
    }

    if (!companiesSnap.empty) {
      for (const compDoc of companiesSnap.docs) {
        const evalResult = evaluateDuplicateScore(leadData, compDoc.data());
        if (evalResult.isMatch) {
          isExistingCustomerMatch = true;
          matchingCustomerId = compDoc.id;
          break;
        }
      }
    }

    // Add duplicate info & match reasons
    leadData.isDuplicate = isDuplicate;
    leadData.similarLeads = similarLeads;
    if (isDuplicate) {
      leadData.duplicateConfidence = topConfidence;
      leadData.duplicateMatchReasons = topReasons;
    }
    if (isExistingCustomerMatch) {
      leadData.isExistingCustomerMatch = true;
      leadData.existingCustomerId = matchingCustomerId;
    }

    // Prepare payload for NetSuite
    const netSuitePayload = {
      companyName: leadData.companyName || 'Unknown',
      customerPhone: leadData.customerPhone || undefined,
      customerServiceEmail: leadData.customerServiceEmail || undefined,
      websiteUrl: leadData.websiteUrl || undefined,
      industryCategory: leadData.industryCategory || undefined,
      campaign: 'Inbound',
      address: {
        address1: leadData.address1 || undefined,
        street: leadData.street || '',
        city: leadData.city || '',
        state: leadData.state || '',
        zip: leadData.zip || '',
        country: 'Australia',
        lat: leadData.latitude || undefined,
        lng: leadData.longitude || undefined,
      },
      contact: {
        firstName: contacts && contacts[0] ? (contacts[0].name?.split(' ')[0] || '') : '',
        lastName: contacts && contacts[0] ? (contacts[0].name?.split(' ').slice(1).join(' ') || '') : '',
        email: contacts && contacts[0] ? contacts[0].email : '',
        phone: contacts && contacts[0] ? contacts[0].phone : '',
      },
      discoveryData: leadData.discoveryData,
      franchiseeInternalId: leadData.franchisee === 'MailPlus Pty Ltd' ? '435' : leadData.franchisee,
      franchiseeName: leadData.franchiseeName,
      bucket: leadData.bucket === '5-free-trial' ? 'inbound' : leadData.bucket,
      noFranchisees: leadData.noFranchisees,
      selectedServiceOption: leadData.selectedServiceOption || undefined,
      pageUrl: leadData.pageUrl || undefined,
      attribution: leadData.attribution,
    };

    let docRef: any;
    let netSuiteSuccess = false;
    let netSuiteId: string | null = null;

    try {
      // Call NetSuite API
      const nsResult = await sendNewLeadToNetSuite(netSuitePayload as any);
      if (nsResult.success && nsResult.leadId) {
        netSuiteSuccess = true;
        netSuiteId = nsResult.leadId;
      } else {
        routingNote += ` NetSuite Sync Failed: ${nsResult.message}.`;
      }
    } catch (nsError) {
      console.error('NetSuite API error:', nsError);
      routingNote += ` NetSuite Sync Error.`;
    }

    let internalid: string | undefined;
    let customerEntityId: string | undefined;
    let bookingUrlId: string | undefined;

    if (netSuiteSuccess && netSuiteId) {
      leadData.syncedWithNetSuite = true;
      internalid = netSuiteId;
      
      try {
        await new Promise(resolve => setTimeout(resolve, 1500));
        const leadRef = db.collection('leads').doc(netSuiteId);
        const leadDoc = await leadRef.get();
        if (leadDoc.exists && leadDoc.data()) {
          const netSuiteLeadData = leadDoc.data()!;
          if (netSuiteLeadData.salesRepAssignedCalendlyLink) {
             accountManagerCalendly = netSuiteLeadData.salesRepAssignedCalendlyLink;
          }
          if (netSuiteLeadData.internalid) internalid = netSuiteLeadData.internalid;
          if (netSuiteLeadData.customerEntityId) customerEntityId = netSuiteLeadData.customerEntityId;
          
          const updates: any = {
            campaign: resolvedCampaign,
            customerCampaign: resolvedCampaign,
          };
          
          // Ensure Kerry O'Neill is assigned as Account Manager post-NetSuite sync for LPO Network leads
          const targetBucket = netSuiteLeadData.bucket || leadData.bucket;
          const isLpoTarget = targetBucket === 'lpo_network' || targetBucket === 'LPO Network' || netSuiteLeadData.lpoLeadId || leadData.lpoLeadId || netSuiteLeadData.isLpoLead || leadData.isLpoLead || /(\bLPO\b|Post Office)/i.test(leadData.companyName || netSuiteLeadData.companyName || '');
          if (isLpoTarget) {
            updates.accountManagerAssigned = "Kerry O'Neill";
            updates.bucket = "lpo_network";
          } else if (!isMultisite) {
            // Ensure NetSuite-created lead does not stay assigned to an AM who is actively on leave
            const nsAmName = typeof netSuiteLeadData.accountManagerAssigned === 'string'
              ? netSuiteLeadData.accountManagerAssigned.trim()
              : '';

            if (nsAmName) {
              const amUsersSnap = await db.collection('users')
                .where('assignedRoles', 'array-contains-any', ['Account Manager', 'Account Managers'])
                .get();
              const allAms: AmCandidate[] = amUsersSnap.docs.map(d => ({ id: d.id, data: d.data() as any }));
              const poolAms = allAms.filter(u =>
                Array.isArray(u.data.assignedRoles) && u.data.assignedRoles.includes('Account Manager')
              );
              const nsAmCandidate = allAms.find(
                u => getUserDisplayName(u.data).toLowerCase() === nsAmName.toLowerCase() || u.id === nsAmName
              );
              if (nsAmCandidate && !canAssignToAm(nsAmCandidate.data)) {
                const resolved = resolveAmWithBackup(nsAmCandidate, allAms)
                  || selectAmWithOptionA(poolAms, allAms);
                if (resolved) {
                  const newAmName = getUserDisplayName(resolved.data) || 'Unknown';
                  updates.accountManagerAssigned = newAmName;
                  if (netSuiteLeadData.salesRepAssigned === netSuiteLeadData.accountManagerAssigned) {
                    updates.salesRepAssigned = newAmName;
                  }
                  accountManagerName = newAmName;
                  accountManagerCalendly = (resolved.data as any).calendlyLink || (resolved.data as any).calendly || accountManagerCalendly;
                  accountManagerEmail = resolved.data.email || accountManagerEmail;
                  routingNote += resolved.usedBackup
                    ? ` Overrode NetSuite AM (${nsAmName}) with Backup AM: ${newAmName}.`
                    : ` Overrode NetSuite AM (${nsAmName}) with available AM: ${newAmName}.`;
                }
              }
            } else if (accountManagerName) {
              updates.accountManagerAssigned = accountManagerName;
            }
          }

          if (netSuiteLeadData.bookingUrlId) {
            bookingUrlId = netSuiteLeadData.bookingUrlId;
          } else {
            bookingUrlId = crypto.randomUUID();
            updates.bookingUrlId = bookingUrlId;
          }

          if (!netSuiteLeadData.generalBookingUrlId) {
            updates.generalBookingUrlId = crypto.randomUUID();
          }

          if (Object.keys(updates).length > 0) {
            await leadRef.set(updates, { merge: true });
          }
        }
      } catch (e) {
        console.error('Failed to fetch lead from Firestore after NetSuite creation:', e);
      }
    } else {
      // If NetSuite fails, create with auto-generated ID in Firestore immediately
      leadData.syncedWithNetSuite = false;
      bookingUrlId = crypto.randomUUID();
      leadData.bookingUrlId = bookingUrlId;
      leadData.generalBookingUrlId = crypto.randomUUID();
      docRef = await db.collection('leads').add(leadData);
    }

    let localMilePlusAuthLink: string | undefined;

    if (isFiveFreeCollections && netSuiteSuccess && netSuiteId && initialStatus !== 'Out of Territory') {
      if (assignedFranchisee === 'MailPlus Pty Ltd') {
        if (accountManagerEmail) {
          try {
            const { sendPhysicalEmail } = await import('@/lib/email-dispatcher');
            const emailHtml = `
              <p>Hi ${accountManagerName || 'Account Manager'},</p>
              <p>A new lead (<strong>${companyName}</strong>) has submitted the 5 Free Collections form.</p>
              <p>However, because multiple franchisees can service this territory, the lead has been assigned to <strong>MailPlus Pty Ltd</strong>.</p>
              <p>Please manually select the correct franchisee for this lead in the system and initiate the LocalMile free trial process.</p>
              <br/>
              <p>Kind regards,</p>
              <p>System Auto-Notifier</p>
            `;
            await sendPhysicalEmail({
              to: accountManagerEmail,
              subject: `5 Free Collections Lead - Manual Franchisee Selection Required for ${companyName}`,
              html: emailHtml,
              customFrom: 'customersucess@mailplus.com.au'
            });
            console.log(`[5 Free Trial] Dispatched AM notification email to ${accountManagerEmail}`);
          } catch (emailErr) {
            console.error('Failed to send multi-franchisee email to Account Manager:', emailErr);
          }
        }
      } else {
        try {
          const { initiateLocalMileTrial } = await import('@/services/netsuite-localmile-proxy');
          const contact = contacts && contacts[0] ? contacts[0] : {};
          const contactFirstName = contact.name?.split(' ')[0] || '';
          const contactLastName = contact.name?.split(' ').slice(1).join(' ') || '';
          const contactEmail = contact.email || '';
          const contactPhone = contact.phone || '';

          const trialResult = await initiateLocalMileTrial({
            leadId: netSuiteId,
            serviceType: 'Adhoc',
            rate: 15,
            contactFirstName,
            contactLastName,
            contactEmail,
            contactPhone,
            userEmail: accountManagerEmail || 'info@mailplus.com.au',
            userName: accountManagerName || undefined,
            accountManagerName: accountManagerName || assignedAccountManager || undefined
          });

          if (trialResult.success && trialResult.localMilePlusAuthLink) {
            localMilePlusAuthLink = trialResult.localMilePlusAuthLink;

            const pmpoRateVal = trialResult.localmilePMPORate !== undefined 
              ? (parseFloat(String(trialResult.localmilePMPORate)) || 15) 
              : 15;

            // Update Lead fields in Firestore
            const leadRef = db.collection('leads').doc(netSuiteId);
            await leadRef.set({
              status: 'LocalMile Opportunity',
              customerStatus: 'LocalMile Opportunity',
              serviceType: 'Adhoc',
              rate: pmpoRateVal,
              pmpoRate: pmpoRateVal,
              bucket: 'account_manager',
              localMileTrialsRemaining: 5,
              ...(trialResult.services ? { services: trialResult.services } : {}),
              ...(trialResult.localmilePMPOInternalID ? { localmilePMPOInternalID: String(trialResult.localmilePMPOInternalID) } : {}),
              ...(trialResult.localmileTrialInternalID ? { localmileTrialInternalID: String(trialResult.localmileTrialInternalID) } : {}),
              ...(trialResult.localmilePMPORate !== undefined ? { localmilePMPORate: pmpoRateVal } : {})
            }, { merge: true });

            // Update primary contact document with registration details
            const contactsRef = db.collection('leads').doc(netSuiteId).collection('contacts');
            const contactsSnap = await contactsRef.get();
            if (!contactsSnap.empty) {
              const firstContactDoc = contactsSnap.docs[0];
              await firstContactDoc.ref.set({
                localMilePlusAuthLink,
                securityCode: trialResult.securityCode
              }, { merge: true });
            } else {
              await contactsRef.add({
                name: `${contactFirstName} ${contactLastName}`.trim(),
                email: contactEmail,
                phone: contactPhone,
                localMilePlusAuthLink,
                securityCode: trialResult.securityCode,
                createdAt: FieldValue.serverTimestamp()
              });
            }

            // Log activity in Firestore
            const activityRef = db.collection('leads').doc(netSuiteId).collection('activity');
            await activityRef.add({
              type: 'Update',
              date: new Date().toISOString(),
              notes: 'Initiated LocalMile Trial (Adhoc at $15)',
              author: 'System API'
            });
          }
        } catch (trialErr) {
          console.error('Failed to initiate automatic LocalMile trial:', trialErr);
        }
      }
    }

    // Only add subcollections if we actually created the document in Firestore
    if (docRef) {
      // Add contacts if provided as sub-collection
      if (contacts && Array.isArray(contacts)) {
        const contactsSubRef = db.collection('leads').doc(docRef.id).collection('contacts');
        let firstContactId: string | undefined;
        for (const contact of contacts) {
          if (contact.name || contact.email) {
            const contactRef = await contactsSubRef.add({
              ...contact,
              createdAt: FieldValue.serverTimestamp()
            });
            if (!firstContactId) {
              firstContactId = contactRef.id;
            }
          }
        }
        if (firstContactId) {
          await db.collection('leads').doc(docRef.id).set({ bookingContactId: firstContactId }, { merge: true });
        }
      }

      // Log initial activity
      const activityRef = db.collection('leads').doc(docRef.id).collection('activity');
      await activityRef.add({
        type: 'Update',
        date: new Date().toISOString(),
        notes: `Lead created via Inbound API. Bucket: Inbound. ${routingNote}${isDuplicate ? ' [POTENTIAL DUPLICATE DETECTED]' : ''}`,
        author: 'System API'
      });
    }

    // Link LPO Lead if lpoLeadId is present
    const finalLpoLeadId = lpoLeadId || lpo_lead_id || leadData.lpoLeadId;
    if (finalLpoLeadId) {
      const createdLeadId = docRef ? docRef.id : netSuiteId;
      if (createdLeadId) {
        await db.collection('lpo_leads').doc(finalLpoLeadId).update({
          linkedLeadId: createdLeadId,
          linkedLeadCompanyName: companyName,
          status: 'Lead Created',
          updatedAt: FieldValue.serverTimestamp()
        });

        // Add activity log to LPO Lead
        await db.collection('lpo_leads').doc(finalLpoLeadId).collection('activity').add({
          type: 'StatusChange',
          notes: `NetSuite sync: Created and linked Lead '${companyName}' (ID: ${createdLeadId}). Status updated to 'Lead Created'.`,
          author: 'NetSuite API',
          createdAt: FieldValue.serverTimestamp()
        });
      }
    }

    const createdLeadId = docRef ? docRef.id : netSuiteId;

    if (createdLeadId && isWebsiteSource && leadData.bucket === 'account_manager') {
      try {
        const bucketHistoryRef = db.collection('leads').doc(createdLeadId).collection('bucket_history');
        const existingBhSnap = await bucketHistoryRef.get();
        if (existingBhSnap.empty) {
          const nowIso = new Date().toISOString();
          const bhEntry = {
            id: `bh-${Date.now()}`,
            oldBucket: 'inbound',
            newBucket: 'account_manager',
            date: nowIso,
            author: 'NetSuite API (Website Inbound)'
          };
          await bucketHistoryRef.add(bhEntry);
          await db.collection('leads').doc(createdLeadId).set({
            originalBucket: 'inbound',
            bucketHistory: FieldValue.arrayUnion(bhEntry)
          }, { merge: true });
        }
      } catch (bhErr) {
        console.error('Failed to record Website lead initial bucket history:', bhErr);
      }
    }

    if (createdLeadId && /^\d+$/.test(createdLeadId)) {
      try {
        const leadDocSnap = await db.collection('leads').doc(createdLeadId).get();
        if (leadDocSnap.exists) {
          const leadDocData = leadDocSnap.data() || {};
          const payloadObject: Record<string, any> = {
            "Document ID": Number(createdLeadId)
          };
          for (const [key, val] of Object.entries(leadDocData)) {
            if (val && typeof (val as any).toDate === 'function') {
              payloadObject[key] = (val as any).toDate().toISOString();
            } else {
              payloadObject[key] = val;
            }
          }
          const apiKey = process.env.GENERAL_API_KEY || process.env.RTA_GENERAL_API_KEY || process.env.MAILPLUS_GENERAL_API_KEY || '';
          if (apiKey) {
            await fetch('https://app.mailplus.com.au/api/v2/leads', {
              method: 'POST',
              headers: {
                'GENERAL_API_KEY': apiKey,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify([payloadObject])
            });
          }
        }
      } catch (syncErr) {
        console.error('Failed to sync numeric lead to MailPlus API v2:', syncErr);
      }
    }

    return NextResponse.json({ 
      success: true, 
      id: docRef ? docRef.id : netSuiteId,
      isDuplicate,
      syncedWithNetSuite: netSuiteSuccess,
      outOfTerritory: initialStatus === 'Out of Territory',
      message: isDuplicate ? 'Lead processed but flagged as potential duplicate.' : 'Lead processed successfully.',
      accountManagerName: accountManagerName || undefined,
      accountManagerCalendly: accountManagerCalendly || undefined,
      internalid,
      customerEntityId,
      bookingUrlId,
      franchiseeName: assignedFranchiseeName,
      localMilePlusAuthLink
    }, { status: 201 });
    
  } catch (error: any) {
    console.error('Error creating lead via API:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
