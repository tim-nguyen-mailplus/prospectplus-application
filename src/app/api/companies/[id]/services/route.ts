import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import type { ServiceSelection } from '@/lib/types';
import { calculateMonthlyValue } from '@/lib/mrr';
import { areSameServiceItem, deduplicateCompanyServices, resolveCanonicalServiceIdentity } from '@/lib/invoice-services-catalog';
import { logActivityServer } from '@/services/firebase-server';
import { logExternalApiRequest } from '@/lib/external-api-logger';
import { guardAgainstRecentServiceChangeOverwrite } from '@/lib/netsuite-status-guard';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function validateApiKey(req: NextRequest): boolean {
  const apiKeyHeader = req.headers.get('x-api-key');
  const { searchParams } = new URL(req.url);
  const apiKeyQuery = searchParams.get('api_key');
  const providedKey = apiKeyHeader || apiKeyQuery;

  const validApiKeys = [
    process.env.PROSPECTPLUS_API_KEY,
    process.env.NETSUITE_API_KEY,
    process.env.EXTERNAL_API_KEY,
    '454e75f843954875ccff72537d7702ba1ab6f65c'
  ].filter(Boolean);

  if (validApiKeys.length > 0) {
    return validApiKeys.includes(providedKey as string);
  }

  // Fallback if no env keys set
  return providedKey === '454e75f843954875ccff72537d7702ba1ab6f65c';
}

function normalizeService(s: any): ServiceSelection {
  if (!s || typeof s !== 'object' || !s.name || typeof s.name !== 'string') {
    throw new Error('Each service item must be an object with a valid "name" property.');
  }

  let frequency: any = s.frequency;
  if (typeof frequency === 'string') {
    const lower = frequency.trim().toLowerCase();
    if (['adhoc', 'ad-hoc', 'ad hoc'].includes(lower)) {
      frequency = 'Adhoc';
    } else if (/fortnight|bi-?weekly/i.test(lower)) {
      frequency = frequency.trim();
    } else {
      frequency = [frequency];
    }
  } else if (Array.isArray(frequency)) {
    if (frequency.length === 1 && typeof frequency[0] === 'string' && ['adhoc', 'ad-hoc', 'ad hoc'].includes(frequency[0].trim().toLowerCase())) {
      frequency = 'Adhoc';
    }
  } else {
    frequency = [];
  }

  const normalized: ServiceSelection = {
    name: s.name.trim(),
    frequency: frequency,
  };

  if (s.id !== undefined) normalized.id = String(s.id);
  if (s.rate !== undefined && !isNaN(Number(s.rate))) normalized.rate = Number(s.rate);
  if (s.rateType === 'monthly' || s.rateType === 'per_service') normalized.rateType = s.rateType;
  if (s.quantity !== undefined && !isNaN(Number(s.quantity))) normalized.quantity = Number(s.quantity);
  if (s.startDate !== undefined) normalized.startDate = String(s.startDate);
  if (s.trialStartDate !== undefined) normalized.trialStartDate = String(s.trialStartDate);
  if (s.trialEndDate !== undefined) normalized.trialEndDate = String(s.trialEndDate);
  if (s.description !== undefined && s.description !== null) normalized.description = String(s.description).trim();
  if (s.details !== undefined && s.details !== null) normalized.details = String(s.details).trim();
  if (normalized.description && !normalized.details) normalized.details = normalized.description;
  if (normalized.details && !normalized.description) normalized.description = normalized.details;

  return normalized;
}

async function handleUpdateServices(
  req: NextRequest,
  rawCompanyId: string,
  defaultMode: 'merge' | 'replace'
) {
  if (!validateApiKey(req)) {
    return NextResponse.json(
      { success: false, message: 'Unauthorized. Please provide a valid X-API-KEY or api_key parameter.' },
      { status: 401 }
    );
  }

  if (!rawCompanyId) {
    return NextResponse.json(
      { success: false, message: 'Missing required parameter: companyId' },
      { status: 400 }
    );
  }

  let body: any;
  try {
    body = await req.json();
  } catch (err) {
    return NextResponse.json(
      { success: false, message: 'Invalid JSON body payload provided.' },
      { status: 400 }
    );
  }

  if (!body || typeof body !== 'object') {
    return NextResponse.json(
      { success: false, message: 'Empty or non-object payload provided.' },
      { status: 400 }
    );
  }

  const rawServices = body.services || body.service;
  if (!rawServices) {
    return NextResponse.json(
      { success: false, message: 'Missing required "services" array or "service" object in payload.' },
      { status: 400 }
    );
  }

  const servicesArray = Array.isArray(rawServices) ? rawServices : [rawServices];
  if (servicesArray.length === 0) {
    return NextResponse.json(
      { success: false, message: '"services" array cannot be empty.' },
      { status: 400 }
    );
  }

  let incomingServices: ServiceSelection[];
  try {
    incomingServices = servicesArray.map(normalizeService);
  } catch (err: any) {
    return NextResponse.json(
      { success: false, message: err.message || 'Invalid service format provided.' },
      { status: 400 }
    );
  }

  const mode = (body.mode === 'replace' || body.mode === 'overwrite')
    ? 'replace'
    : (body.mode === 'merge' || body.mode === 'update')
      ? 'merge'
      : defaultMode;

  // Resolve company document ID (supports doc ID, internalid, internalId, prospectPlusId)
  let companyDocId = rawCompanyId;
  let companyRef = db.collection('companies').doc(companyDocId);
  let companySnap = await companyRef.get();

  if (!companySnap.exists) {
    let querySnap = await db.collection('companies').where('internalid', '==', rawCompanyId).limit(1).get();
    if (querySnap.empty && !isNaN(Number(rawCompanyId))) {
      querySnap = await db.collection('companies').where('internalid', '==', Number(rawCompanyId)).limit(1).get();
    }
    if (querySnap.empty) {
      querySnap = await db.collection('companies').where('internalId', '==', rawCompanyId).limit(1).get();
    }
    if (querySnap.empty) {
      querySnap = await db.collection('companies').where('prospectPlusId', '==', rawCompanyId).limit(1).get();
    }

    if (!querySnap.empty) {
      companyDocId = querySnap.docs[0].id;
      companyRef = db.collection('companies').doc(companyDocId);
      companySnap = querySnap.docs[0];
    } else {
      // Try searching leads collection if company doc is not found
      let leadRef = db.collection('leads').doc(rawCompanyId);
      let leadSnap = await leadRef.get();
      if (!leadSnap.exists) {
        let leadQuerySnap = await db.collection('leads').where('internalid', '==', rawCompanyId).limit(1).get();
        if (leadQuerySnap.empty && !isNaN(Number(rawCompanyId))) {
          leadQuerySnap = await db.collection('leads').where('internalid', '==', Number(rawCompanyId)).limit(1).get();
        }
        if (leadQuerySnap.empty) {
          leadQuerySnap = await db.collection('leads').where('internalId', '==', rawCompanyId).limit(1).get();
        }
        if (!leadQuerySnap.empty) {
          companyDocId = leadQuerySnap.docs[0].id;
          companyRef = db.collection('companies').doc(companyDocId);
          companySnap = await companyRef.get();
          if (!companySnap.exists) {
            // Document is in leads, use leads ref as target
            companyRef = db.collection('leads').doc(companyDocId);
            companySnap = leadQuerySnap.docs[0];
          }
        }
      } else {
        companyDocId = leadSnap.id;
        companyRef = db.collection('companies').doc(companyDocId);
        companySnap = await companyRef.get();
        if (!companySnap.exists) {
          companyRef = db.collection('leads').doc(companyDocId);
          companySnap = leadSnap;
        }
      }

      if (!companySnap.exists) {
        await logExternalApiRequest({
          req,
          route: '/api/v1/companies/[id]/services',
          companyId: rawCompanyId,
          body,
          statusCode: 404,
          outcome: `Company document not found for ID: ${rawCompanyId}`,
        });
        return NextResponse.json(
          { success: false, message: `Company document not found for ID: ${rawCompanyId}` },
          { status: 404 }
        );
      }
    }
  }

  const existingData = companySnap.data() || {};
  let firestoreServices: any[] = [];
  try {
    const servicesSnap = await db.collection('services').get();
    if (!servicesSnap.empty) {
      firestoreServices = servicesSnap.docs.map(d => ({ docId: d.id, ...d.data() }));
    }
  } catch {
    // Non-blocking fallback to standard catalog
  }

  const currentServices: ServiceSelection[] = deduplicateCompanyServices(
    Array.isArray(existingData.services) ? existingData.services : [],
    firestoreServices
  );

  let finalServices: ServiceSelection[];

  if (mode === 'replace') {
    finalServices = deduplicateCompanyServices(incomingServices, firestoreServices);
  } else {
    // Merge mode: Update matching service or append
    finalServices = [...currentServices];

    for (const newService of incomingServices) {
      const identity = resolveCanonicalServiceIdentity(newService, firestoreServices);
      const canonicalCode = identity.code || newService.name.trim();
      const matchIndex = finalServices.findIndex(existing => {
        if (newService.id && existing.id && newService.id === existing.id) {
          return true;
        }
        return areSameServiceItem(existing, newService, firestoreServices);
      });

      if (matchIndex >= 0) {
        finalServices[matchIndex] = {
          ...finalServices[matchIndex],
          ...newService,
          name: (canonicalCode || finalServices[matchIndex].name) as any
        };
      } else {
        finalServices.push({
          ...newService,
          name: canonicalCode as any
        });
      }
    }
    finalServices = deduplicateCompanyServices(finalServices, firestoreServices);
  }

  const { searchParams } = new URL(req.url);
  const forceOverwrite =
    body.force === true ||
    body.forceServiceOverwrite === true ||
    searchParams.get('force') === 'true';

  const serviceGuard = guardAgainstRecentServiceChangeOverwrite(finalServices, existingData, {
    force: forceOverwrite,
  });

  if (serviceGuard.prevented) {
    const targetCollection = companyRef.path.startsWith('leads/') ? 'leads' : 'companies';
    const skipNow = new Date().toISOString();
    console.info(
      `[Services Route] Blocked stale service overwrite for ${targetCollection}/${companyDocId}: ${serviceGuard.reason}`
    );

    await companyRef.collection('activity').add({
      type: 'Update',
      date: skipNow,
      notes: `Blocked stale External API service overwrite (preserved recent service change from ${serviceGuard.lastServiceChangeDate}).`,
      author: 'External API',
    }).catch(() => {});

    await logExternalApiRequest({
      req,
      route: '/api/v1/companies/[id]/services',
      companyId: companyDocId,
      body,
      statusCode: 200,
      outcome: `Skipped stale service overwrite: ${serviceGuard.reason}`,
    });

    return NextResponse.json(
      {
        success: true,
        skipped: true,
        message: 'Skipped stale service overwrite to protect recent ProspectPlus service change.',
        reason: serviceGuard.reason,
        companyId: companyDocId,
        mode,
        services: existingData.services,
      },
      { status: 200 }
    );
  }

  const now = new Date().toISOString();
  const calculatedMrr = calculateMonthlyValue({ services: finalServices, customerStatus: 'Won' }, true);

  // Update target company document
  const primaryUpdates: any = {
    services: finalServices,
    monthlyValue: calculatedMrr,
    mrr: calculatedMrr,
    estimatedMrr: calculatedMrr,
    serviceChangeRequested: false,
    updatedAt: FieldValue.serverTimestamp()
  };
  if (existingData?.customerStatus === 'Service Change Requested') {
    primaryUpdates.customerStatus = 'Signed';
  }
  await companyRef.update(primaryUpdates);

  const targetCollection = companyRef.path.startsWith('leads/') ? 'leads' : 'companies';
  const serviceNames = finalServices.map((s: any) => s.name).filter(Boolean).join(', ');
  logActivityServer(companyDocId, targetCollection, {
    type: 'Update',
    notes: `Services updated via API: ${finalServices.length} service(s)${serviceNames ? ` (${serviceNames})` : ''} — MRR $${calculatedMrr.toFixed(2)}.`,
    author: 'API / Service Sync',
  }).catch(() => { });

  // If doc also exists in companies collection (when target was leads), sync to companies collection as well
  if (companyRef.path.startsWith('leads/')) {
    const matchingCompanyRef = db.collection('companies').doc(companyDocId);
    const matchingCompanySnap = await matchingCompanyRef.get();
    if (matchingCompanySnap.exists) {
      const mData = matchingCompanySnap.data();
      const mUpdates: any = {
        services: finalServices,
        monthlyValue: calculatedMrr,
        mrr: calculatedMrr,
        estimatedMrr: calculatedMrr,
        serviceChangeRequested: false,
        updatedAt: FieldValue.serverTimestamp()
      };
      if (mData?.customerStatus === 'Service Change Requested') {
        mUpdates.customerStatus = 'Signed';
      }
      await matchingCompanyRef.update(mUpdates);
    }
  } else {
    // If target was companies collection, also check and sync to leads doc if present
    const matchingLeadRef = db.collection('leads').doc(companyDocId);
    const matchingLeadSnap = await matchingLeadRef.get();
    if (matchingLeadSnap.exists) {
      const mData = matchingLeadSnap.data();
      const mUpdates: any = {
        services: finalServices,
        monthlyValue: calculatedMrr,
        mrr: calculatedMrr,
        estimatedMrr: calculatedMrr,
        serviceChangeRequested: false,
        updatedAt: FieldValue.serverTimestamp()
      };
      if (mData?.customerStatus === 'Service Change Requested') {
        mUpdates.customerStatus = 'Signed';
      }
      await matchingLeadRef.update(mUpdates);
    }
  }

  // Auto-complete any pending change_of_service requests for this company
  try {
    const pendingCsRequests = await db.collection('cs_requests')
      .where('leadId', '==', companyDocId)
      .where('status', '==', 'Pending')
      .where('requestType', '==', 'change_of_service')
      .get();

    for (const docSnap of pendingCsRequests.docs) {
      await docSnap.ref.update({
        status: 'Completed',
        updatedServices: finalServices,
        newMRR: calculatedMrr,
        savedMRR: calculatedMrr,
        processedBy: 'API Service Update',
        processedAt: now,
        updatedAt: FieldValue.serverTimestamp()
      });
    }
  } catch (csErr) {
    console.warn('[Services Route] Error auto-completing cs_requests:', csErr);
  }

  // Log activity
  try {
    await companyRef.collection('activity').add({
      type: 'Update',
      date: now,
      notes: `Services updated via API (${incomingServices.length} service(s) ${mode === 'replace' ? 'replaced' : 'merged'}).`,
      author: 'External API'
    });
  } catch (actErr) {
    console.error('Failed to write activity log for service update:', actErr);
  }

  await logExternalApiRequest({
    req,
    route: '/api/v1/companies/[id]/services',
    companyId: companyDocId,
    body,
    statusCode: 200,
    outcome: `Services updated (${mode}, ${finalServices.length} service(s)).`,
  });

  return NextResponse.json({
    success: true,
    message: 'Services updated successfully.',
    companyId: companyDocId,
    mode,
    services: finalServices
  }, { status: 200 });
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const resolvedParams = await params;
  return handleUpdateServices(req, resolvedParams.id, 'merge');
}

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const resolvedParams = await params;
  return handleUpdateServices(req, resolvedParams.id, 'replace');
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const resolvedParams = await params;
  return handleUpdateServices(req, resolvedParams.id, 'merge');
}
