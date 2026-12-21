import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { mergeAdditionalAddresses } from '@/lib/address-utils';
import { generateSearchKeywords } from '@/lib/search/search-utils';
import {
  guardAgainstAccountManagerOverwrite,
  guardAgainstExternalCancellationOverwrite,
  guardAgainstLocalMilePendingOverwrite,
  guardAgainstLostCustomerStatusOverwrite,
  guardAgainstRecentServiceChangeOverwrite,
} from '@/lib/netsuite-status-guard';
import {
  notifyCompanyEntityIdMismatch,
  notifyLostCustomerStatusMismatch,
  notifyMissingCompanyOnExternalApi,
} from '@/lib/netsuite-status-mismatch-alert';
import { changeMailPlusCustomerCompanyNameOnServer } from '@/services/mailplus-customer-deactivation-server';
import { logExternalApiRequest } from '@/lib/external-api-logger';
import { recordServiceSnapshotServer } from '@/lib/service-snapshot-server';
import { recordDocumentRevision } from '@/lib/document-revision-server';
import type { Lead } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const cleanId = String(resolvedParams.id || '').trim();

    if (!cleanId) {
      return NextResponse.json({ success: false, message: 'Missing company ID.' }, { status: 400 });
    }

    const collectionName = 'companies' as const;
    const docSnap = await db.collection(collectionName).doc(cleanId).get();
    if (!docSnap.exists) {
      void notifyMissingCompanyOnExternalApi({
        docId: cleanId,
        method: req.method,
        endpoint: `/api/v1/companies/${cleanId}`,
      });
      return NextResponse.json({ success: false, message: 'Company not found.' }, { status: 404 });
    }

    const leadId = docSnap.id;
    const lead = { id: leadId, ...docSnap.data() } as Lead;

    // Fetch contacts subcollection
    const contactsSnap = await db.collection(collectionName).doc(leadId).collection('contacts').get().catch(() => null);
    const contacts = contactsSnap ? contactsSnap.docs.map(d => ({ id: d.id, ...d.data() })) : (lead.contacts || []);

    // Fetch addresses subcollection and merge with any document-level additionalAddresses
    const addressesSnap = await db.collection(collectionName).doc(leadId).collection('addresses').get().catch(() => null);
    const subcollectionAddresses = addressesSnap ? addressesSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [];
    const additionalAddresses = mergeAdditionalAddresses(
      Array.isArray(lead.additionalAddresses) ? lead.additionalAddresses : [],
      subcollectionAddresses as any[]
    );

    return NextResponse.json({
      success: true,
      id: leadId,
      collection: collectionName,
      company: {
        ...lead,
        id: leadId,
        contacts,
        additionalAddresses
      }
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id] GET] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

async function handleUpdate(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  let cleanId = '';
  let body: any = null;
  try {
    const resolvedParams = await params;
    cleanId = String(resolvedParams.id || '').trim();

    if (!cleanId) {
      return NextResponse.json({ success: false, message: 'Missing company ID.' }, { status: 400 });
    }

    body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const collectionName = 'companies' as const;
    const docRef = db.collection(collectionName).doc(cleanId);
    const docSnap = await docRef.get();
    if (!docSnap.exists) {
      void notifyMissingCompanyOnExternalApi({
        docId: cleanId,
        method: req.method,
        endpoint: `/api/v1/companies/${cleanId}`,
        payload: body,
      });
      await logExternalApiRequest({
        req,
        route: '/api/v1/companies/[id]',
        companyId: cleanId,
        body,
        statusCode: 404,
        outcome: `Company "${cleanId}" not found.`,
      });
      return NextResponse.json({ success: false, message: `Company "${cleanId}" not found.` }, { status: 404 });
    }

    const existingData = docSnap.data() || {};
    const existingEntityId = String(
      existingData.entityId || existingData.customerEntityId || ''
    ).trim();
    const incomingEntityId = String(
      body.entityId ?? body.customerEntityId ?? ''
    ).trim();

    if (existingEntityId && incomingEntityId && existingEntityId !== incomingEntityId) {
      void notifyCompanyEntityIdMismatch({
        docId: docSnap.id,
        method: req.method,
        endpoint: `/api/v1/companies/${cleanId}`,
        existingData,
        existingEntityId,
        incomingEntityId,
        payload: body,
      });
      await logExternalApiRequest({
        req,
        route: '/api/v1/companies/[id]',
        companyId: docSnap.id,
        body,
        statusCode: 409,
        outcome: `Customer ID (entityId) mismatch: existing "${existingEntityId}" vs incoming "${incomingEntityId}".`,
      });
      return NextResponse.json(
        {
          success: false,
          message: `Customer ID (entityId) mismatch for companies/${docSnap.id}: existing "${existingEntityId}" vs incoming "${incomingEntityId}". Update blocked.`,
        },
        { status: 409 }
      );
    }

    const matches = [
      {
        lead: { id: docSnap.id, ...existingData } as Lead,
        leadId: docSnap.id,
        collectionName,
      },
    ];

    const baseUpdatePayload: Record<string, any> = {
      ...body,
      updatedAt: FieldValue.serverTimestamp()
    };

    // Protect system / immutable fields
    delete baseUpdatePayload.id;
    delete baseUpdatePayload.createdAt;
    delete baseUpdatePayload.collection;
    delete baseUpdatePayload.contacts;
    delete baseUpdatePayload.invoices;

    // Handle primary site address nesting
    if (body.address && typeof body.address === 'object') {
      if (body.address.street) baseUpdatePayload.street = body.address.street;
      if (body.address.city) baseUpdatePayload.city = body.address.city;
      if (body.address.state) baseUpdatePayload.state = body.address.state;
      if (body.address.zip) baseUpdatePayload.zip = body.address.zip;
      if (body.address.lat !== undefined) baseUpdatePayload.latitude = body.address.lat;
      if (body.address.lng !== undefined) baseUpdatePayload.longitude = body.address.lng;
    }

    const alertedIds = new Set<string>();
    await Promise.all(
      matches.map(async ({ lead, leadId, collectionName }) => {
        const docRef = db.collection(collectionName).doc(leadId);
        const updatePayload: Record<string, any> = {
          ...baseUpdatePayload,
        };
        const attemptedStatusValues = {
          customerStatus: updatePayload.customerStatus,
          status: updatePayload.status,
          netsuiteLeadStatus: updatePayload.netsuiteLeadStatus,
        };
        const guardResult = guardAgainstLocalMilePendingOverwrite(
          updatePayload,
          lead,
          collectionName === 'companies'
        );
        const cancelGuardResult = guardAgainstExternalCancellationOverwrite(updatePayload, lead);
        const lostStatusGuardResult = guardAgainstLostCustomerStatusOverwrite(updatePayload, lead);
        const amGuardResult = guardAgainstAccountManagerOverwrite(updatePayload, lead, {
          force: Boolean(body.forceAccountManagerOverwrite),
        });
        if (amGuardResult.prevented) {
          console.info(
            `[API /api/v1/companies/${leadId}] Preserved existing Account Manager (${amGuardResult.preservedAccountManager}); stripped external fields: ${amGuardResult.strippedFields.join(', ')}`
          );
        }
        const serviceGuardResult = Object.prototype.hasOwnProperty.call(updatePayload, 'services')
          ? guardAgainstRecentServiceChangeOverwrite(updatePayload.services, lead, {
              force: Boolean(body.force || body.forceServiceOverwrite),
            })
          : { prevented: false, reason: '', lastServiceChangeDate: null, matchesArchivedHistory: false };
        if (serviceGuardResult.prevented) {
          console.info(
            `[API /api/v1/companies/${leadId}] Blocked stale service overwrite (${serviceGuardResult.reason}); stripped services/MRR fields.`
          );
          delete updatePayload.services;
          delete updatePayload.monthlyValue;
          delete updatePayload.mrr;
          delete updatePayload.estimatedMrr;
        }
        if (lostStatusGuardResult.prevented) {
          console.info(
            `[API /api/v1/companies/${leadId}] Preserved Lost status (${lostStatusGuardResult.preservedStatus}); stripped fields: ${lostStatusGuardResult.strippedFields.join(', ')}`
          );
          if (collectionName === 'companies' && !alertedIds.has(leadId)) {
            alertedIds.add(leadId);
            void notifyLostCustomerStatusMismatch({
              leadId,
              collectionName,
              endpoint: `/api/v1/companies/${cleanId} (${req.method})`,
              existingData: lead,
              attemptedValues: attemptedStatusValues,
              strippedFields: lostStatusGuardResult.strippedFields,
              preservedStatus: lostStatusGuardResult.preservedStatus,
            });
          }
        }
        updatePayload.searchKeywords = generateSearchKeywords({
          ...lead,
          ...updatePayload,
          id: leadId
        });

        await recordDocumentRevision({
          collection: collectionName,
          docId: leadId,
          beforeData: lead,
          updatePayload,
          route: `/api/v1/companies/${cleanId}`,
          method: req.method,
          source: 'external_api',
          actor: 'External API',
        });

        if (Array.isArray(updatePayload.services)) {
          await recordServiceSnapshotServer({
            companyId: leadId,
            collection: collectionName,
            source: 'External API',
            route: '/api/v1/companies/[id]',
            method: req.method,
            beforeDoc: lead,
            afterServices: updatePayload.services,
            afterMrr: typeof updatePayload.mrr === 'number' ? updatePayload.mrr : undefined,
          });
        }

        await docRef.update(updatePayload);

        // Activity log entry
        await docRef.collection('activity').add({
          type: 'Update',
          date: new Date().toISOString(),
          notes: `Company details updated via External API.${updatePayload.status ? ` Status: ${updatePayload.status}.` : ''}${guardResult.prevented ? ` (Preserved existing status '${guardResult.preservedStatus}' instead of overwriting to LocalMile Pending)` : ''}${cancelGuardResult.prevented ? ` (Preserved existing ProspectPlus cancellation details; ignored external fields: ${cancelGuardResult.strippedFields.join(', ')})` : ''}${serviceGuardResult.prevented ? ` (Preserved recent service change from ${serviceGuardResult.lastServiceChangeDate}; ignored stale external services)` : ''}${amGuardResult.prevented ? ` (Preserved existing Account Manager '${amGuardResult.preservedAccountManager}'; ignored external fields: ${amGuardResult.strippedFields.join(', ')})` : ''}`,
          author: 'External API'
        });

        if (body.rtaDisplayName !== undefined) {
          const prevRtaDisplayName = String(lead.rtaDisplayName || '').trim();
          const nextRtaDisplayName = String(body.rtaDisplayName || '').trim();
          if (nextRtaDisplayName && nextRtaDisplayName !== prevRtaDisplayName) {
            await changeMailPlusCustomerCompanyNameOnServer({
              leadId,
              companyName: nextRtaDisplayName,
            }).catch((err) => {
              console.warn(`[API /api/v1/companies/${leadId}] Failed to sync RTA Display Name to MailPlus:`, err);
            });
          }
        }
      })
    );

    const updatedTargets = matches.map((m) => ({ id: m.leadId, collection: m.collectionName }));

    await logExternalApiRequest({
      req,
      route: '/api/v1/companies/[id]',
      companyId: matches[0].leadId,
      body,
      statusCode: 200,
      outcome: 'Company updated successfully.',
    });

    return NextResponse.json({
      success: true,
      id: matches[0].leadId,
      collection: matches[0].collectionName,
      updatedTargets,
      message: 'Company updated successfully.'
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id] UPDATE] error:', error);
    await logExternalApiRequest({
      req,
      route: '/api/v1/companies/[id]',
      companyId: cleanId || null,
      body,
      statusCode: 500,
      outcome: error?.message || 'Internal Server Error',
    });
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(req, context);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(req, context);
}
