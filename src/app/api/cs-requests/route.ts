import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { Lead, ServiceSelection } from '@/lib/types';
import { calculateMonthlyValue } from '@/lib/mrr';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import { getFranchiseeInfoForLead } from '@/lib/cancellation-franchisee-email';
import { findLeadByIdOrInternalId } from '@/lib/lead-lookup';
import { syncCsOutcomeToAccountsEnquiry } from '@/lib/accounts-enquiry-server';
import { isValidEmailAddress } from '@/lib/staff-lookup-utils';
import { guardAgainstExternalCancellationOverwrite } from '@/lib/netsuite-status-guard';
import { resolveVerifiedMultiCustomerInfo } from '@/lib/multi-customer-server';

const db = getFirestore(adminApp);

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const AttachmentSchema = z.object({
  name: z.string().optional().default('Attachment'),
  url: z.string().optional().default(''),
  size: z.union([z.number(), z.string()]).optional().nullable(),
  type: z.string().optional().nullable(),
  uploadedAt: z.string().optional().nullable(),
}).passthrough();

const CSRequestSchema = z.object({
  requestType: z.enum(['change_of_service', 'cancellation']),
  leadId: z.any().transform(v => (v !== undefined && v !== null ? String(v) : undefined)).optional(),
  prospectPlusId: z.any().transform(v => (v !== undefined && v !== null ? String(v) : undefined)).optional(),
  netsuiteId: z.any().transform(v => (v !== undefined && v !== null ? String(v) : undefined)).optional(),
  companyName: z.string().optional().nullable(),
  contactEmail: z.string().optional().nullable().or(z.literal('')),
  contactPhone: z.any().transform(v => (v !== undefined && v !== null ? String(v) : undefined)).optional(),
  contactName: z.string().optional().nullable(),
  requestedBy: z.string().optional().nullable(),
  capturedBy: z.string().optional().nullable(),
  capturedByEmail: z.string().trim().optional().nullable(),
  
  // Change of Service specific fields
  serviceChangeCategories: z.array(z.string()).optional().nullable(),
  requestedServices: z.array(z.any()).optional().nullable(),
  effectiveDate: z.string().optional().nullable(),
  
  // Cancellation specific fields
  cancellationTheme: z.string().optional().nullable(),
  cancellationThemeId: z.string().optional().nullable(),
  cancellationWhy: z.string().optional().nullable(),
  cancellationWhyId: z.string().optional().nullable(),
  cancellationReason: z.string().optional().nullable(),
  cancellationReasonId: z.string().optional().nullable(),
  cancellationDate: z.string().optional().nullable(),
  trueServiceCancellationDate: z.string().optional().nullable(),

  attachments: z.array(AttachmentSchema).optional().nullable(),
  notes: z.string().optional().nullable(),
  processedBy: z.string().optional().nullable(),
}).passthrough();

function calculateServicesMRR(services: ServiceSelection[]): number {
  return calculateMonthlyValue({ services, customerStatus: 'Won' }, true);
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const validated = CSRequestSchema.parse(body);

    const capturedByEmail = validated.capturedByEmail?.trim() || '';
    if (capturedByEmail && !isValidEmailAddress(capturedByEmail)) {
      return NextResponse.json(
        { success: false, error: 'Please provide a valid staff email address.' },
        { status: 400 }
      );
    }

    const lookupId = validated.leadId || validated.netsuiteId || validated.prospectPlusId;
    let leadId = lookupId || '';
    let existingLead: Lead | null = null;
    let collectionName: 'companies' | 'leads' = 'leads';

    if (lookupId) {
      const result = await findLeadByIdOrInternalId(lookupId);
      if (result) {
        existingLead = result.lead;
        leadId = result.leadId;
        collectionName = result.collectionName;
      }
    }

    // Lookup by companyName as fallback if lookupId failed
    if (!existingLead && validated.companyName) {
      const compSnap = await db.collection('companies').where('companyName', '==', validated.companyName).limit(1).get();
      if (!compSnap.empty) {
        const leadDoc = compSnap.docs[0];
        existingLead = { id: leadDoc.id, ...leadDoc.data() } as Lead;
        leadId = leadDoc.id;
        collectionName = 'companies';
      } else {
        const leadSnap = await db.collection('leads').where('companyName', '==', validated.companyName).limit(1).get();
        if (!leadSnap.empty) {
          const leadDoc = leadSnap.docs[0];
          existingLead = { id: leadDoc.id, ...leadDoc.data() } as Lead;
          leadId = leadDoc.id;
          collectionName = 'leads';
        }
      }
    }

    const requestedDate = new Date().toISOString();
    const companyName = validated.companyName || existingLead?.companyName || 'Unknown Company';
    const prospectPlusId = validated.prospectPlusId || (existingLead as any)?.prospectPlusId || (existingLead as any)?.prospectplusId || (existingLead as any)?.prospect_plus_id || leadId;
    const originalServices = existingLead?.services || [];
    const originalMRR = calculateServicesMRR(originalServices);
    const isCancellation = validated.requestType === 'cancellation';

    // Clean attachments to avoid any unsupported undefined fields in Firestore
    const rawAttachments = validated.attachments || [];
    const attachments = rawAttachments.map(att => {
      const item: any = {
        name: att.name || 'Attachment',
        url: att.url || '',
      };
      if (att.size !== undefined && att.size !== null) item.size = Number(att.size) || 0;
      if (att.type) item.type = String(att.type);
      if (att.uploadedAt) item.uploadedAt = String(att.uploadedAt);
      return item;
    });

    let rawRequestedServices = validated.requestedServices;
    if (!rawRequestedServices && !isCancellation) {
      rawRequestedServices = originalServices;
    }

    // Clean services list for Firestore
    const cleanServices = (list: any[]) => {
      if (!list || !Array.isArray(list)) return [];
      return list.map(s => {
        if (!s) return null;
        const res: any = {
          name: s.name || '',
          frequency: s.frequency || 'Adhoc',
        };
        const rateNum = typeof s.rate === 'number' ? s.rate : parseFloat(String(s.rate || 0));
        if (!isNaN(rateNum)) res.rate = rateNum;
        if (s.quantity !== undefined && s.quantity !== null) res.quantity = Number(s.quantity) || 1;
        if (s.id) res.id = String(s.id);
        if (s.startDate) res.startDate = String(s.startDate);
        return res;
      }).filter(Boolean);
    };

    const cleanRequestedServices = cleanServices(rawRequestedServices || []);
    const cleanOriginalServices = cleanServices(originalServices || []);

    // 4. Update Document in correct collection (companies or leads)
    // Keep signed customer status as 'Signed' rather than overwriting with 'Cancellation Requested' or 'Service Change Requested'
    if (leadId) {
      const targetDocRef = db.collection(collectionName).doc(leadId);
      const existingRawStatus = String((existingLead as any)?.customerStatus || existingLead?.status || '').trim();
      const shouldNormalizeToSigned =
        collectionName === 'companies' ||
        ['Signed', 'Won', 'Customer', 'Signed Customer', 'Cancellation Requested', 'Service Change Requested', 'Cancellation Pending'].includes(existingRawStatus);

      const updateData: any = {
        bucket: 'customer_success',
        ...(shouldNormalizeToSigned ? { customerStatus: 'Signed' } : {}),
        ...(isCancellation ? {
          cancellationRequested: true,
          cancellationReason: validated.cancellationReason || 'Other',
          cancellationTheme: validated.cancellationTheme || 'Customer Portal Request',
          cancellationWhy: validated.cancellationWhy || '',
          cancellationNotes: validated.notes || '',
          cancellationdate: validated.cancellationDate || requestedDate.split('T')[0],
          cancellationDate: validated.cancellationDate || requestedDate.split('T')[0],
          cancellationCategory: validated.cancellationWhy || 'External Request',
        } : {
          serviceChangeRequested: true,
          lastServiceChangeRequestDate: requestedDate,
        })
      };

      if (attachments.length > 0) {
        updateData.attachments = FieldValue.arrayUnion(...attachments);
      }

      if (isCancellation && existingLead) {
        guardAgainstExternalCancellationOverwrite(updateData, existingLead as Record<string, any>);
      }

      // Safe update with set({ merge: true }) so it never fails with NOT_FOUND
      await targetDocRef.set(updateData, { merge: true });
    }

    // 5. Add document to cs_requests collection
    const multiInfo = leadId
      ? await resolveVerifiedMultiCustomerInfo(leadId).catch(() => ({ isMultiCustomer: false as const, role: undefined, parentCompanyId: undefined, parentCompanyName: undefined }))
      : { isMultiCustomer: false as const, role: undefined, parentCompanyId: undefined, parentCompanyName: undefined };
    const multiCustomerFields = multiInfo.isMultiCustomer
      ? {
          isMultiCustomer: true,
          ...(multiInfo.role ? { multiCustomerRole: multiInfo.role } : {}),
          ...(multiInfo.parentCompanyId ? { parentCompanyId: multiInfo.parentCompanyId } : {}),
          ...(multiInfo.parentCompanyName ? { parentCompanyName: multiInfo.parentCompanyName } : {}),
        }
      : {};

    const csRequestsRef = db.collection('cs_requests');
    const csReqDoc = await csRequestsRef.add({
      source: 'public_portal',
      requestType: validated.requestType,
      leadId,
      franchisee: (existingLead as any)?.franchisee || (existingLead as any)?.franchiseeName || 'Unassigned',
      prospectPlusId,
      netsuiteId: validated.netsuiteId || (existingLead as any)?.netsuiteId || '',
      companyName,
      ...multiCustomerFields,
      contactName: validated.contactName || '',
      requestedBy: validated.requestedBy || validated.contactName || '',
      capturedBy: validated.capturedBy || validated.processedBy || 'Customer Portal',
      capturedByEmail,
      contactEmail: validated.contactEmail || '',
      contactPhone: validated.contactPhone || '',
      requestedDate,
      
      // Change of service fields
      serviceChangeCategories: validated.serviceChangeCategories || [],
      requestedServices: cleanRequestedServices,
      effectiveDate: validated.effectiveDate || requestedDate.split('T')[0],
      
      // Cancellation fields
      cancellationTheme: validated.cancellationTheme || 'Customer Portal Request',
      cancellationWhy: validated.cancellationWhy || '',
      cancellationReason: validated.cancellationReason || 'Other',
      cancellationDate: validated.cancellationDate || requestedDate.split('T')[0],
      trueServiceCancellationDate: validated.trueServiceCancellationDate || validated.cancellationDate || requestedDate.split('T')[0],
      
      attachments,
      notes: validated.notes || '',
      status: 'Pending',
      originalServices: cleanOriginalServices,
      originalMRR,
      processedBy: validated.processedBy || validated.capturedBy || 'Customer Online Portal',
      collectionName,
      createdAt: FieldValue.serverTimestamp(),
    });

    // 6. If cancellation, mirror into 'cancellations' collection for backward compatibility
    let cancellationId = '';
    if (isCancellation) {
      const cancelRef = db.collection('cancellations');
      const cancelDoc = await cancelRef.add({
        source: 'public_portal',
        leadId,
        franchisee: (existingLead as any)?.franchisee || (existingLead as any)?.franchiseeName || 'Unassigned',
        prospectPlusId,
        netsuiteId: validated.netsuiteId || (existingLead as any)?.netsuiteId || '',
        companyName,
        ...multiCustomerFields,
        contactName: validated.contactName || '',
        requestedBy: validated.requestedBy || validated.contactName || '',
        capturedBy: validated.capturedBy || validated.processedBy || 'Customer Portal',
        capturedByEmail,
        contactEmail: validated.contactEmail || '',
        contactPhone: validated.contactPhone || '',
        requestedDate,
        cancellationDate: validated.cancellationDate || requestedDate.split('T')[0],
        trueServiceCancellationDate: validated.trueServiceCancellationDate || validated.cancellationDate || requestedDate.split('T')[0],
        cancellationTheme: validated.cancellationTheme || 'Customer Portal Request',
        cancellationWhy: validated.cancellationWhy || '',
        cancellationReason: validated.cancellationReason || 'Other',
        cancellationNotes: validated.notes || '',
        attachments,
        processedBy: validated.processedBy || validated.capturedBy || 'Customer Online Portal',
        status: 'Pending',
        originalServices: cleanOriginalServices,
        collectionName,
        createdAt: FieldValue.serverTimestamp(),
      });
      cancellationId = cancelDoc.id;
    }

    // 7. Add entry to company or lead profile activity subcollection
    if (leadId) {
      const activityRef = db.collection(collectionName).doc(leadId).collection('activity');
      const attachInfo = attachments.length > 0 ? `\nAttachments (${attachments.length}): ${attachments.map(a => a.name).join(', ')}` : '';
      const extContactStr = validated.requestedBy || validated.contactName || 'N/A';
      const intStaffStr = validated.capturedBy || validated.processedBy || 'Customer Portal';
      const activityNote = isCancellation
        ? `Cancellation request received via Service Portal.\nPerson Requesting (External): ${extContactStr}\nCaptured By (Internal): ${intStaffStr}\nReason: ${validated.cancellationReason || 'N/A'}\nNotes: ${validated.notes || 'None'}\nRequested Stop Date: ${validated.cancellationDate || 'N/A'}${attachInfo}`
        : `Change of Service request received via Service Portal.\nPerson Requesting (External): ${extContactStr}\nCaptured By (Internal): ${intStaffStr}\nCategories: ${(validated.serviceChangeCategories || []).join(', ') || 'N/A'}\nEffective Date: ${validated.effectiveDate || 'N/A'}\nNotes: ${validated.notes || 'None'}${attachInfo}`;

      await activityRef.add({
        type: 'Update',
        date: requestedDate,
        notes: activityNote,
        author: intStaffStr,
        syncedWithNetSuite: false,
        csRequestId: csReqDoc.id,
        ...(attachments.length > 0 ? { attachments } : {}),
      });
    }

    // 8. Dispatch notification email to Sarah & Alexandra
    try {
      await sendCSRequestNotificationEmail({
        requestType: validated.requestType,
        leadId,
        prospectPlusId,
        netsuiteId: validated.netsuiteId || (existingLead as any)?.netsuiteId || '',
        companyName,
        ...multiCustomerFields,
        contactName: validated.contactName || '',
        requestedBy: validated.requestedBy || validated.contactName || '',
        capturedBy: validated.capturedBy || validated.processedBy || 'Internal Staff / Customer Portal',
        capturedByEmail: capturedByEmail || undefined,
        contactEmail: validated.contactEmail || '',
        contactPhone: validated.contactPhone || '',
        serviceChangeCategories: validated.serviceChangeCategories || [],
        requestedServices: cleanRequestedServices,
        effectiveDate: validated.effectiveDate || requestedDate.split('T')[0],
        cancellationTheme: validated.cancellationTheme || 'Customer Portal Request',
        cancellationWhy: validated.cancellationWhy || '',
        cancellationReason: validated.cancellationReason || 'Other',
        cancellationNotes: validated.notes || '',
        cancellationDate: validated.cancellationDate || requestedDate.split('T')[0],
        trueServiceCancellationDate: validated.trueServiceCancellationDate || validated.cancellationDate || requestedDate.split('T')[0],
        attachments,
        notes: validated.notes || '',
        processedBy: validated.capturedBy || validated.processedBy || 'Internal Staff / Customer Portal',
      });
    } catch (emailErr) {
      console.error('[CS Requests API] Error sending email notification:', emailErr);
    }

    return NextResponse.json({
      success: true,
      requestId: csReqDoc.id,
      cancellationId,
      leadId,
      message: `${isCancellation ? 'Cancellation' : 'Change of Service'} request submitted successfully`
    }, { status: 201 });

  } catch (error: any) {
    const isZodError = error instanceof z.ZodError || error?.name === 'ZodError';
    if (isZodError) {
      const errDetails = error.errors || [];
      const errorMsg = 'Validation failed: ' + errDetails.map((e: any) => `${e.path.join('.')}: ${e.message}`).join(', ');
      console.error('[CS Requests API Validation Error]:', errorMsg, errDetails);
      return NextResponse.json({
        success: false,
        error: errorMsg,
        details: errDetails
      }, { status: 400 });
    }

    console.error('[CS Requests API Error]:', error);
    return NextResponse.json({
      success: false,
      error: error?.message || 'Internal server error'
    }, { status: 500 });
  }
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const action = searchParams.get('action');
    const leadId = searchParams.get('leadId');
    const prospectPlusId = searchParams.get('prospectPlusId');
    const requestId = searchParams.get('requestId');

    if (action === 'recipients' && (leadId || prospectPlusId)) {
      const targetId = leadId || prospectPlusId || '';
      const franInfo = await getFranchiseeInfoForLead(targetId);

      let contactEmail = '';
      let contactName = '';
      const compDoc = await db.collection('companies').doc(targetId).get();
      const leadDoc = compDoc.exists ? compDoc : await db.collection('leads').doc(targetId).get();
      if (leadDoc.exists) {
        const d = leadDoc.data();
        contactEmail = d?.contactEmail || d?.email || '';
        contactName = d?.contactName || (d?.firstName ? `${d.firstName} ${d.lastName || ''}`.trim() : '');
      }

      return NextResponse.json({
        success: true,
        franchiseeEmail: franInfo.franchiseeEmail || '',
        franchiseeName: franInfo.franchiseeName || '',
        franchiseeContact: franInfo.franchiseeContact || '',
        contactEmail,
        contactName,
        defaultCc: 'mailplusit@mailplus.com.au, sarah.hart@mailplus.com.au, alexandra.bathman@mailplus.com.au',
        suggestedTo: franInfo.franchiseeEmail || contactEmail || '',
      });
    }

    if (requestId) {
      const docSnap = await db.collection('cs_requests').doc(requestId).get();
      if (!docSnap.exists) {
        return NextResponse.json({ success: false, error: 'Request not found' }, { status: 404 });
      }
      return NextResponse.json({ success: true, request: { id: docSnap.id, ...docSnap.data() } });
    }

    if (!leadId && !prospectPlusId) {
      return NextResponse.json({ success: false, error: 'leadId or prospectPlusId is required' }, { status: 400 });
    }

    const candidateIds = Array.from(new Set([leadId, prospectPlusId].filter(Boolean))) as string[];
    const csQueries = [];
    const cancelQueries = [];
    for (const id of candidateIds) {
      csQueries.push(db.collection('cs_requests').where('leadId', '==', id).get());
      csQueries.push(db.collection('cs_requests').where('prospectPlusId', '==', id).get());
      cancelQueries.push(db.collection('cancellations').where('leadId', '==', id).get());
      cancelQueries.push(db.collection('cancellations').where('prospectPlusId', '==', id).get());
    }

    const primaryId = leadId || prospectPlusId || '';
    const [csSnapshots, cancelSnapshots, compSnap, leadSnap] = await Promise.all([
      Promise.all(csQueries),
      Promise.all(cancelQueries),
      primaryId ? db.collection('companies').doc(primaryId).get() : Promise.resolve(null),
      primaryId ? db.collection('leads').doc(primaryId).get() : Promise.resolve(null),
    ]);

    // Auto-heal signed customer documents where customerStatus was previously set to 'Cancellation Requested' or 'Service Change Requested'
    let docDataForFallback: any = null;
    for (const snap of [compSnap, leadSnap]) {
      if (snap && snap.exists) {
        const d = snap.data() || {};
        if (!docDataForFallback) docDataForFallback = { id: snap.id, ...d };
        const rawCustStatus = String(d.customerStatus || '').trim();
        const rawStatus = String(d.status || '').trim();
        const isCancelStatus = rawCustStatus === 'Cancellation Requested' || rawStatus === 'Cancellation Requested';
        const isSvcStatus = rawCustStatus === 'Service Change Requested' || rawStatus === 'Service Change Requested';
        if (isCancelStatus || isSvcStatus) {
          const healUpdates: any = {
            customerStatus: 'Signed',
          };
          if (rawStatus === 'Cancellation Requested' || rawStatus === 'Service Change Requested') {
            healUpdates.status = 'Signed';
          }
          if (isCancelStatus) healUpdates.cancellationRequested = true;
          if (isSvcStatus) healUpdates.serviceChangeRequested = true;
          await snap.ref.update(healUpdates).catch(e => console.warn('[CS Requests GET] Auto-heal warning:', e));
          docDataForFallback = { ...docDataForFallback, ...healUpdates };
        }
      }
    }

    const map = new Map<string, any>();
    for (const snap of csSnapshots) {
      for (const d of snap.docs) {
        map.set(d.id, { id: d.id, ...d.data() });
      }
    }

    const cancelMap = new Map<string, any>();
    for (const snap of cancelSnapshots) {
      for (const d of snap.docs) {
        cancelMap.set(d.id, { id: d.id, _collection: 'cancellations', ...d.data() });
      }
    }

    const sortByNewest = (a: any, b: any) => {
      const tA = new Date(a.requestedDate || a.createdAt?._seconds ? a.createdAt._seconds * 1000 : a.createdAt || 0).getTime() || 0;
      const tB = new Date(b.requestedDate || b.createdAt?._seconds ? b.createdAt._seconds * 1000 : b.createdAt || 0).getTime() || 0;
      return tB - tA;
    };

    const allRequests = Array.from(map.values()).sort(sortByNewest);
    const activeRequests = allRequests.filter(r => 
      r.requestType === 'change_of_service' && 
      (!r.status || r.status === 'Pending' || r.status === 'In Progress')
    );

    const activeCsCancellations = allRequests.filter(r =>
      r.requestType === 'cancellation' &&
      (!r.status || r.status === 'Pending' || r.status === 'In Progress' || r.status === 'Save Stage')
    );
    const activeLegacyCancellations = Array.from(cancelMap.values())
      .sort(sortByNewest)
      .filter(r => !r.status || r.status === 'Pending' || r.status === 'In Progress' || r.status === 'Save Stage');

    let activeCancellationRequest = activeCsCancellations[0] || activeLegacyCancellations[0] || null;
    if (!activeCancellationRequest && docDataForFallback?.cancellationRequested) {
      const rawSt = String(docDataForFallback.customerStatus || docDataForFallback.status || '').toLowerCase();
      if (!rawSt.includes('lost')) {
        activeCancellationRequest = {
          id: `doc-${primaryId}`,
          requestType: 'cancellation',
          leadId: primaryId,
          companyName: docDataForFallback.companyName || '',
          cancellationTheme: docDataForFallback.cancellationTheme || '',
          cancellationThemeId: docDataForFallback.cancellationThemeId || '',
          cancellationWhy: docDataForFallback.cancellationWhy || docDataForFallback.cancellationCategory || '',
          cancellationWhyId: docDataForFallback.cancellationWhyId || '',
          cancellationReason: docDataForFallback.cancellationReason || '',
          cancellationReasonId: docDataForFallback.cancellationReasonId || '',
          cancellationDate: docDataForFallback.cancellationdate || docDataForFallback.cancellationDate || '',
          notes: docDataForFallback.cancellationNotes || '',
          processedBy: docDataForFallback.cancellationProcessedBy || '',
          status: 'Pending',
        };
      }
    }

    const allCancellationDocs = [
      ...allRequests.filter(r => r.requestType === 'cancellation'),
      ...Array.from(cancelMap.values()),
    ].sort((a: any, b: any) => {
      const getT = (x: any) => {
        const raw =
          x.processedAt ||
          x.cancelledAt ||
          x.serviceCancelledOnDate ||
          x.requestedDate ||
          (x.updatedAt?._seconds ? x.updatedAt._seconds * 1000 : x.updatedAt) ||
          (x.createdAt?._seconds ? x.createdAt._seconds * 1000 : x.createdAt) ||
          0;
        return new Date(raw).getTime() || 0;
      };
      return getT(b) - getT(a);
    });

    const NON_CANCELLED_STATUSES = new Set([
      'Saved',
      'Withdrawn',
      'Rejected',
      'Pending',
      'In Progress',
      'Save Stage',
    ]);

    const processedCancellationRequest =
      allCancellationDocs.find((r) => {
        const st = String(r.status || '').trim();
        if (NON_CANCELLED_STATUSES.has(st)) return false;
        return st === 'Cancelled' || st === 'Completed' || Boolean(r.processedAt || r.cancelledAt || r.serviceCancelledOnDate);
      }) || null;

    const savedCancellationHistory = allCancellationDocs.filter(
      (r) => String(r.status || '').trim() === 'Saved'
    );

    return NextResponse.json(
      {
        success: true,
        activeRequest: activeRequests[0] || null,
        activeCancellationRequest,
        processedCancellationRequest,
        savedCancellationHistory,
        requests: allRequests,
      },
      {
        headers: {
          'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
        },
      }
    );
  } catch (error: any) {
    console.error('[CS Requests GET Error]:', error);
    return NextResponse.json({ success: false, error: error?.message || 'Internal server error' }, { status: 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const body = await request.json();
    const { requestId, leadId: bodyLeadId, prospectPlusId: bodyProspectPlusId, requestType: bodyRequestType, action, notes, requestedServices, effectiveDate, serviceChangeCategories, userDisplayName = 'Staff User' } = body;

    if (!requestId) {
      return NextResponse.json({ success: false, error: 'requestId is required' }, { status: 400 });
    }

    const isDocFallback = String(requestId).startsWith('doc-');
    let reqRef = db.collection('cs_requests').doc(requestId);
    let reqSnap = !isDocFallback ? await reqRef.get() : null;

    if (!isDocFallback && (!reqSnap || !reqSnap.exists)) {
      const cancelRef = db.collection('cancellations').doc(requestId);
      const cancelSnap = await cancelRef.get();
      if (cancelSnap.exists) {
        reqRef = cancelRef;
        reqSnap = cancelSnap;
      }
    }

    if (!isDocFallback && (!reqSnap || !reqSnap.exists)) {
      return NextResponse.json({ success: false, error: 'CS request not found' }, { status: 404 });
    }

    const reqData = reqSnap?.exists ? (reqSnap.data() || {}) : {};
    const leadId = reqData.leadId || bodyLeadId || (isDocFallback ? String(requestId).replace(/^doc-/, '') : '');
    const collectionName = reqData.collectionName || 'companies';
    const isCancelRequestType =
      reqData.requestType === 'cancellation' ||
      bodyRequestType === 'cancellation' ||
      reqRef.parent.id === 'cancellations' ||
      isDocFallback;
    const nowIso = new Date().toISOString();

    if (action === 'cancel') {
      const candidateIds = Array.from(
        new Set(
          [
            leadId,
            bodyLeadId,
            reqData.prospectPlusId,
            bodyProspectPlusId,
            isDocFallback ? String(requestId).replace(/^doc-/, '') : '',
          ]
            .map((v) => (v ? String(v).trim() : ''))
            .filter(Boolean)
        )
      );
      const targetId = candidateIds[0] || '';

      if (isCancelRequestType) {
        // 1. Fetch company / lead docs and any matching cancellation docs in cs_requests / cancellations
        const [compSnaps, leadSnaps, csSnapList, cancelSnapList, linkedCancelSnap] = await Promise.all([
          Promise.all(candidateIds.map((id) => db.collection('companies').doc(id).get())),
          Promise.all(candidateIds.map((id) => db.collection('leads').doc(id).get())),
          Promise.all(
            candidateIds.flatMap((id) => [
              db.collection('cs_requests').where('leadId', '==', id).get(),
              db.collection('cs_requests').where('prospectPlusId', '==', id).get(),
            ])
          ),
          Promise.all(
            candidateIds.flatMap((id) => [
              db.collection('cancellations').where('leadId', '==', id).get(),
              db.collection('cancellations').where('prospectPlusId', '==', id).get(),
            ])
          ),
          !isDocFallback ? db.collection('cancellations').where('csRequestId', '==', requestId).get() : Promise.resolve(null),
        ]);

        const existingDocSnaps = [
          ...compSnaps.filter((s) => s.exists),
          ...leadSnaps.filter((s) => s.exists),
        ];
        const compSnap = compSnaps.find((s) => s.exists) || null;
        const leadSnap = leadSnaps.find((s) => s.exists) || null;
        const fallbackDocData = (compSnap?.exists ? compSnap.data() : null) || (leadSnap?.exists ? leadSnap.data() : null) || {};

        // 2. Capture full cancellation request details for Activity History before deleting
        const reqStopDate =
          reqData.cancellationDate ||
          reqData.cancellationdate ||
          reqData.trueServiceCancellationDate ||
          fallbackDocData.cancellationDate ||
          fallbackDocData.cancellationdate ||
          '';
        const reqTheme = reqData.cancellationTheme || fallbackDocData.cancellationTheme || '';
        const reqWhy = reqData.cancellationWhy || reqData.cancellationCategory || fallbackDocData.cancellationWhy || fallbackDocData.cancellationCategory || '';
        const reqReason = reqData.cancellationReason || fallbackDocData.cancellationReason || '';
        const reqRequestedBy = reqData.requestedBy || reqData.contactName || '';
        const reqCapturedBy = reqData.capturedBy || reqData.processedBy || fallbackDocData.cancellationProcessedBy || '';
        const reqRequestedDate = reqData.requestedDate || '';
        const reqNotes = reqData.notes || reqData.cancellationNotes || fallbackDocData.cancellationNotes || '';

        const detailLines: string[] = [
          `Cancellation request (#${requestId}) was withdrawn by ${userDisplayName}. All cancellation request details have been deleted.`,
        ];
        if (reqRequestedBy) detailLines.push(`Requested By: ${reqRequestedBy}`);
        if (reqCapturedBy) detailLines.push(`Captured By: ${reqCapturedBy}`);
        if (reqRequestedDate) detailLines.push(`Requested Date: ${reqRequestedDate}`);
        if (reqStopDate) detailLines.push(`Requested Stop Date: ${reqStopDate}`);
        if (reqTheme || reqWhy || reqReason) {
          detailLines.push(`Reason: ${[reqTheme, reqWhy, reqReason].filter(Boolean).join(' > ')}`);
        }
        if (reqNotes) detailLines.push(`Request Notes: ${reqNotes}`);
        if (notes) detailLines.push(`Withdrawal Reason: ${notes}`);
        const actNote = detailLines.join('\n');

        // 3. Delete the cancellation request doc(s) from cs_requests and cancellations (preserve historical 'Saved' records)
        const docsToDelete = new Map<string, FirebaseFirestore.DocumentReference>();
        if (reqSnap?.exists) {
          docsToDelete.set(`${reqRef.parent.id}/${reqRef.id}`, reqRef);
        }
        const allMatchedDocs = [
          ...csSnapList.flatMap((s) => s.docs),
          ...cancelSnapList.flatMap((s) => s.docs),
          ...(linkedCancelSnap?.docs || []),
        ];
        for (const d of allMatchedDocs) {
          const dData = d.data();
          const dType = dData.requestType || (d.ref.parent.id === 'cancellations' ? 'cancellation' : '');
          const dStatus = String(dData.status || '').trim();
          if (dStatus === 'Saved') continue;
          if (d.id === requestId || dData.csRequestId === requestId || dType === 'cancellation') {
            docsToDelete.set(`${d.ref.parent.id}/${d.id}`, d.ref);
          }
        }
        await Promise.all(Array.from(docsToDelete.values()).map((ref) => ref.delete()));

        // 4. Delete all cancellation request fields on company / lead docs and normalize status
        const updatedDocPaths = new Set<string>();
        for (const snap of existingDocSnaps) {
          if (snap && snap.exists && !updatedDocPaths.has(snap.ref.path)) {
            updatedDocPaths.add(snap.ref.path);
            const docData = snap.data() || {};
            const docUpdates: Record<string, any> = {
              cancellationRequested: false,
              cancellationReminderSent: false,
              cancellationReason: FieldValue.delete(),
              cancellationReasonId: FieldValue.delete(),
              cancellationTheme: FieldValue.delete(),
              cancellationThemeId: FieldValue.delete(),
              cancellationWhy: FieldValue.delete(),
              cancellationWhyId: FieldValue.delete(),
              cancellationCategory: FieldValue.delete(),
              cancellationNotes: FieldValue.delete(),
              cancellationDate: FieldValue.delete(),
              cancellationdate: FieldValue.delete(),
              trueServiceCancellationDate: FieldValue.delete(),
              cancellationType: FieldValue.delete(),
              cancelledByFranchisee: FieldValue.delete(),
              isFranchiseeCancelled: FieldValue.delete(),
              cancellationProcessedAt: FieldValue.delete(),
              cancellationProcessedBy: FieldValue.delete(),
              serviceCancelledOnDate: FieldValue.delete(),
              serviceCancelledBy: FieldValue.delete(),
              scheduledCancellation: FieldValue.delete(),
              updatedAt: FieldValue.serverTimestamp(),
            };
            if (
              docData.customerStatus !== 'Lost Customer' &&
              docData.status !== 'Lost Customer' &&
              docData.statusReason &&
              (docData.statusReason === docData.cancellationReason || docData.statusReason === reqReason)
            ) {
              docUpdates.statusReason = FieldValue.delete();
            }
            if (
              docData.customerStatus === 'Service Change Requested' ||
              docData.customerStatus === 'Cancellation Requested'
            ) {
              docUpdates.customerStatus = 'Signed';
            }
            if (
              docData.status === 'Service Change Requested' ||
              docData.status === 'Cancellation Requested'
            ) {
              docUpdates.status = 'Signed';
            }
            await snap.ref.update(docUpdates);
          }
        }

        // 5. Store withdrawal & deleted request details in Activity History
        const activityTargetRef = compSnap?.exists ? compSnap.ref : (leadSnap?.exists ? leadSnap.ref : null);
        if (activityTargetRef) {
          await activityTargetRef.collection('activity').add({
            type: 'Update',
            date: nowIso,
            notes: actNote,
            author: userDisplayName,
            syncedWithNetSuite: false,
          });
        }

        await syncCsOutcomeToAccountsEnquiry({
          leadId: targetId || undefined,
          csRequestDocId: reqRef.parent.id === 'cs_requests' ? reqRef.id : undefined,
          cancellationDocId: reqRef.parent.id === 'cancellations' ? reqRef.id : undefined,
          outcome: 'saved',
          actor: userDisplayName,
          notes: notes || 'Cancellation request withdrawn / customer saved by Customer Success',
        });

        return NextResponse.json({
          success: true,
          message: 'Cancellation request withdrawn and all cancellation details deleted successfully',
        });
      }

      // Change of Service request cancellation
      if (reqSnap?.exists) {
        const currentNotes = reqData.notes || reqData.cancellationNotes || '';
        const cancelReasonNote = notes ? `\n[Cancellation Reason]: ${notes}` : '';
        await reqRef.update({
          status: 'Cancelled',
          cancelledAt: nowIso,
          cancelledBy: userDisplayName,
          notes: `${currentNotes}${cancelReasonNote}`.trim(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }

      if (targetId) {
        const compRef = db.collection('companies').doc(targetId);
        const leadRef = db.collection('leads').doc(targetId);
        const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

        const actNote = `Active Change of Service request (#${requestId}) was cancelled by ${userDisplayName}.${notes ? `\nReason: ${notes}` : ''}`;

        for (const snap of [compSnap, leadSnap]) {
          if (snap.exists) {
            const docData = snap.data();
            const docUpdates: any = {
              serviceChangeRequested: false,
              updatedAt: FieldValue.serverTimestamp(),
            };
            if (
              docData?.customerStatus === 'Service Change Requested' ||
              docData?.customerStatus === 'Cancellation Requested'
            ) {
              docUpdates.customerStatus = 'Signed';
            }
            if (
              docData?.status === 'Service Change Requested' ||
              docData?.status === 'Cancellation Requested'
            ) {
              docUpdates.status = 'Signed';
            }
            await snap.ref.update(docUpdates);
          }
        }

        const activityTargetRef = compSnap.exists ? compRef : (leadSnap.exists ? leadRef : null);
        if (activityTargetRef) {
          await activityTargetRef.collection('activity').add({
            type: 'Update',
            date: nowIso,
            notes: actNote,
            author: userDisplayName,
            syncedWithNetSuite: false
          });
        }
      }

      return NextResponse.json({
        success: true,
        message: 'Service change request cancelled successfully'
      });
    }

    if (action === 'update') {
      const updates: any = {
        updatedAt: FieldValue.serverTimestamp(),
        lastEditedBy: userDisplayName,
        lastEditedAt: nowIso,
      };

      if (requestedServices !== undefined && Array.isArray(requestedServices)) {
        updates.requestedServices = requestedServices;
      }
      if (effectiveDate !== undefined) {
        updates.effectiveDate = effectiveDate;
      }
      if (serviceChangeCategories !== undefined && Array.isArray(serviceChangeCategories)) {
        updates.serviceChangeCategories = serviceChangeCategories;
      }
      if (notes !== undefined) {
        updates.notes = notes;
      }

      await reqRef.update(updates);

      // Log activity
      if (leadId) {
        let targetCol = collectionName;
        let docRef = db.collection(targetCol).doc(leadId);
        let docSnap = await docRef.get();
        if (!docSnap.exists) {
          targetCol = targetCol === 'companies' ? 'leads' : 'companies';
          docRef = db.collection(targetCol).doc(leadId);
          docSnap = await docRef.get();
        }

        if (docSnap.exists) {
          const servicesSummary = (requestedServices || reqData.requestedServices || []).map((s: any) => {
            const freq = Array.isArray(s.frequency) ? s.frequency.join(', ') : (s.frequency || 'Adhoc');
            const rate = s.rate !== undefined ? `$${Number(s.rate).toFixed(2)}` : 'N/A';
            return `${s.name} (${freq} @ ${rate})`;
          }).join(', ');

          const actNote = `Service Change Request (#${requestId}) was edited by ${userDisplayName}.\nEffective Date: ${effectiveDate || reqData.effectiveDate || 'N/A'}\nServices: ${servicesSummary || 'Unchanged'}${notes ? `\nNotes: ${notes}` : ''}`;

          await docRef.collection('activity').add({
            type: 'Update',
            date: nowIso,
            notes: actNote,
            author: userDisplayName,
            syncedWithNetSuite: false
          });
        }
      }

      const updatedSnap = await reqRef.get();
      return NextResponse.json({
        success: true,
        message: 'Service change request updated successfully',
        request: { id: updatedSnap.id, ...updatedSnap.data() }
      });
    }

    return NextResponse.json({ success: false, error: `Invalid action: ${action}` }, { status: 400 });
  } catch (error: any) {
    console.error('[CS Requests PATCH Error]:', error);
    return NextResponse.json({ success: false, error: error?.message || 'Internal server error' }, { status: 500 });
  }
}


