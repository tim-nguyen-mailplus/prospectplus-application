import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { generateRandomAlphanumeric } from '@/lib/prospect-plus-id';
import { deactivateMailPlusCustomerOnServer } from '@/services/mailplus-customer-deactivation-server';
import {
  guardAgainstAccountManagerOverwrite,
  guardAgainstExternalCancellationOverwrite,
  guardAgainstLocalMilePendingOverwrite,
  guardAgainstLostCustomerStatusOverwrite,
  guardAgainstRecentServiceChangeOverwrite,
  isLocalMilePendingStatus,
  isProtectedFromLocalMilePending,
} from '@/lib/netsuite-status-guard';
import { recordServiceSnapshotServer } from '@/lib/service-snapshot-server';

const db = getFirestore(adminApp);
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
    return val;
  }
  return val;
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const apiKeyHeader = req.headers.get('x-api-key');
  const resolvedParams = await params;
  const leadId = resolvedParams.id;

  if (!API_KEY || apiKeyHeader !== API_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const rawBody = await req.json();
    
    // Unwrap all values in the body
    const body: any = {};
    for (const [key, value] of Object.entries(rawBody)) {
      const unwrapped = unwrapValue(value);
      if (unwrapped !== undefined) {
        body[key] = unwrapped;
      } else {
        body[key] = null; // Ensure we don't send undefined to Firestore
      }
    }

    const leadRef = db.collection('leads').doc(leadId);
    
    // Verify lead exists
    const leadSnap = await leadRef.get();
    if (!leadSnap.exists) {
      return NextResponse.json({ error: 'Lead not found' }, { status: 404 });
    }

    // Prepare update data
    const updateData: any = {
      ...body,
      updatedAt: FieldValue.serverTimestamp()
    };

    // Remove protected fields if they exist in body
    delete updateData.id;
    delete updateData.createdAt;

    // Check existing data
    const existingData = leadSnap.data() || {};
    if (!existingData.prospectPlusId && !body.prospectPlusId) {
      updateData.prospectPlusId = await generateUniqueProspectPlusId(db);
    }
    if (!existingData.createdAt) {
      updateData.createdAt = FieldValue.serverTimestamp();
    }

    // Evaluate LocalMile bucket and Customer Success assignment rules
    const compSnap = await db.collection('companies').doc(leadId).get();
    const companyExists = compSnap.exists;
    const isProtectedStatus = isProtectedFromLocalMilePending(existingData, companyExists);
    const guardResult = guardAgainstLocalMilePendingOverwrite(updateData, existingData, companyExists);
    const cancelGuardResult = guardAgainstExternalCancellationOverwrite(updateData, existingData);
    const lostStatusGuardResult = guardAgainstLostCustomerStatusOverwrite(updateData, existingData);
    const amGuardResult = guardAgainstAccountManagerOverwrite(updateData, existingData, {
      force: Boolean(body.forceAccountManagerOverwrite),
    });
    if (amGuardResult.prevented) {
      console.info(
        `[PATCH /api/leads/${leadId}] Preserved existing Account Manager (${amGuardResult.preservedAccountManager}); stripped external fields: ${amGuardResult.strippedFields.join(', ')}`
      );
    }
    const serviceGuardResult = Object.prototype.hasOwnProperty.call(updateData, 'services')
      ? guardAgainstRecentServiceChangeOverwrite(updateData.services, existingData, {
          force: Boolean(body.force || body.forceServiceOverwrite),
        })
      : { prevented: false, reason: '', lastServiceChangeDate: null, matchesArchivedHistory: false };
    if (serviceGuardResult.prevented) {
      console.info(
        `[PATCH /api/leads/${leadId}] Blocked stale service overwrite (${serviceGuardResult.reason}); stripped services/MRR fields.`
      );
      delete updateData.services;
      delete updateData.monthlyValue;
      delete updateData.mrr;
      delete updateData.estimatedMrr;
    }
    if (lostStatusGuardResult.prevented) {
      console.info(
        `[PATCH /api/leads/${leadId}] Preserved Lost status (${lostStatusGuardResult.preservedStatus}); stripped external fields: ${lostStatusGuardResult.strippedFields.join(', ')}`
      );
    }
    if (cancelGuardResult.prevented) {
      console.info(
        `[PATCH /api/leads/${leadId}] Preserved existing ProspectPlus cancellation details (${cancelGuardResult.preservedReason}); stripped external fields: ${cancelGuardResult.strippedFields.join(', ')}`
      );
    }

    const targetStatus = updateData.customerStatus || updateData.status || updateData.netsuiteLeadStatus;
    const isLocalMilePending =
      !guardResult.prevented &&
      !isProtectedStatus &&
      (isLocalMilePendingStatus(targetStatus) || body.localMileTermsAccepted === true);
    const isLocalMileOpportunity = targetStatus === 'LocalMile Opportunity';
    const currentBucket = existingData.bucket || (existingData.fieldSales ? 'field_sales' : 'outbound');

    if (isLocalMilePending) {
      updateData.bucket = 'account_manager';
      if (!existingData.dateLocalmileAccepted) updateData.dateLocalmileAccepted = new Date().toISOString();
      if (!existingData.localMileAcceptedAt) updateData.localMileAcceptedAt = new Date().toISOString();
    } else if (isLocalMileOpportunity && currentBucket !== 'outbound' && !isProtectedStatus) {
      updateData.bucket = 'account_manager';
    } else if (guardResult.prevented || (isProtectedStatus && body.localMileTermsAccepted === true)) {
      if (!existingData.dateLocalmileAccepted) updateData.dateLocalmileAccepted = new Date().toISOString();
      if (!existingData.localMileAcceptedAt) updateData.localMileAcceptedAt = new Date().toISOString();
    }

    const effectiveBucket = updateData.bucket || currentBucket;
    const isLpoAccount = effectiveBucket === 'lpo_network' || effectiveBucket === 'LPO Network' || existingData.lpoLeadId || updateData.lpoLeadId || existingData.isLpoLead || updateData.isLpoLead || /(\bLPO\b|Post Office)/i.test(updateData.companyName || existingData.companyName || '');
    if (isLpoAccount) {
      updateData.accountManagerAssigned = "Kerry O'Neill";
      if (!updateData.bucket && currentBucket !== 'lpo_network' && currentBucket !== 'lpo_plus') {
        updateData.bucket = 'lpo_network';
      }
    }

    const effectiveSource = updateData.customerSource || updateData.source || updateData.leadSource || existingData.customerSource || existingData.source || existingData.leadSource || '';
    const isWebsiteSourceLead = typeof effectiveSource === 'string' && effectiveSource.trim().toLowerCase().includes('website');

    if (isWebsiteSourceLead) {
      const incomingOrExistingCamp = updateData.campaign || existingData.campaign;
      const incomingOrExistingCustCamp = updateData.customerCampaign || existingData.customerCampaign;
      if (!incomingOrExistingCamp || String(incomingOrExistingCamp).trim().toLowerCase() === 'outbound') {
        updateData.campaign = 'Inbound';
      }
      if (!incomingOrExistingCustCamp || String(incomingOrExistingCustCamp).trim().toLowerCase() === 'outbound') {
        updateData.customerCampaign = 'Inbound';
      }
      if (!existingData.originalBucket) {
        updateData.originalBucket = 'inbound';
      }
      const finalBucket = updateData.bucket || currentBucket;
      if (finalBucket === 'account_manager') {
        try {
          const bhSnap = await leadRef.collection('bucket_history').get();
          if (bhSnap.empty && (!existingData.bucketHistory || existingData.bucketHistory.length === 0)) {
            const nowIso = new Date().toISOString();
            const bhEntry = {
              id: `bh-${Date.now()}`,
              oldBucket: 'inbound',
              newBucket: 'account_manager',
              date: existingData.dateLeadEntered || existingData.createdAt || nowIso,
              author: 'NetSuite API (Website Inbound)'
            };
            await leadRef.collection('bucket_history').add(bhEntry);
            updateData.bucketHistory = FieldValue.arrayUnion(bhEntry);
          }
        } catch (bhErr) {
          console.error('Failed to log Website lead bucket history in PATCH:', bhErr);
        }
      }
    }

    // Perform update
    if (Array.isArray(updateData.services)) {
      await recordServiceSnapshotServer({
        companyId: leadId,
        collection: 'leads',
        source: 'NetSuite API',
        route: '/api/leads/[id]',
        method: req.method,
        beforeDoc: existingData,
        afterServices: updateData.services,
        afterMrr: typeof updateData.mrr === 'number' ? updateData.mrr : undefined,
      });
    }

    await leadRef.update(updateData);

    // If lead is marked as Lost via API, deactivate customer/ShipMate access in MailPlus
    const normStatus = typeof targetStatus === 'string' ? targetStatus.trim().toLowerCase() : '';
    if (
      normStatus === 'lost' ||
      normStatus === 'lost customer' ||
      normStatus.includes('lost') ||
      normStatus === 'shipmate trial stopped' ||
      normStatus === 'localmile trial stopped'
    ) {
      const resolvedNsId = String(
        updateData.netsuiteId ||
        existingData.netsuiteId ||
        updateData.internalid ||
        existingData.internalid ||
        updateData.internalId ||
        existingData.internalId ||
        updateData.customerEntityId ||
        existingData.customerEntityId ||
        (/^\d+$/.test(String(leadId).trim()) ? String(leadId).trim() : '')
      ).trim();

      await deactivateMailPlusCustomerOnServer({
        leadId,
        nsId: resolvedNsId || undefined,
        triggeredBy: 'NetSuite API',
        deactivateStaff: true,
      }).catch((err) => console.warn('[PATCH /api/leads/[id]] MailPlus deactivation warning:', err));
    }

    // Link LPO Lead if lpoLeadId/lpo_lead_id is present
    const finalLpoLeadId = body.lpoLeadId || body.lpo_lead_id;
    if (finalLpoLeadId) {
      await db.collection('lpo_leads').doc(finalLpoLeadId).update({
        linkedLeadId: leadId,
        linkedLeadCompanyName: body.companyName || existingData.companyName || 'Unknown',
        status: 'Lead Created',
        updatedAt: FieldValue.serverTimestamp()
      });

      // Add activity log to LPO Lead
      await db.collection('lpo_leads').doc(finalLpoLeadId).collection('activity').add({
        type: 'StatusChange',
        notes: `NetSuite sync: Linked Lead updated (ID: ${leadId}). Status set to 'Lead Created'.`,
        author: 'NetSuite API',
        createdAt: FieldValue.serverTimestamp()
      });
    }

    // Log activity
    const activityRef = db.collection('leads').doc(leadId).collection('activity');
    await activityRef.add({
      type: 'Update',
      date: new Date().toISOString(),
      notes: `Lead updated via NetSuite API.${body.netsuiteLeadStatus ? ` NetSuite Status: ${body.netsuiteLeadStatus}` : ''}${guardResult.prevented ? ` (Preserved existing status '${guardResult.preservedStatus}' instead of overwriting to LocalMile Pending)` : ''}${amGuardResult.prevented ? ` (Preserved existing Account Manager '${amGuardResult.preservedAccountManager}'; ignored external fields: ${amGuardResult.strippedFields.join(', ')})` : ''}`,
      author: 'NetSuite API'
    });

    return NextResponse.json({ 
      success: true, 
      id: leadId,
      message: 'Lead updated successfully.'
    });

  } catch (error: any) {
    console.error('Error updating lead via API:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
