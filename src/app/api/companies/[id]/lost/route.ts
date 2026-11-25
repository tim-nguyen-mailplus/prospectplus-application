import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { syncCsOutcomeToAccountsEnquiry } from '@/lib/accounts-enquiry-server';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import {
  guardAgainstExternalCancellationOverwrite,
  hasExistingCancellationReason,
} from '@/lib/netsuite-status-guard';

const db = getFirestore(adminApp);
const API_KEY = process.env.PROSPECTPLUS_API_KEY;

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const apiKeyHeader = req.headers.get('x-api-key');
  const resolvedParams = await params;
  const companyId = resolvedParams.id;

  if (!API_KEY || apiKeyHeader !== API_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const {
      cancellationDate,
      cancellationReason,
      cancellationReasonId,
      cancellationTheme,
      cancellationThemeId,
      cancellationWhyId,
      cancellationCategory,
      notes,
      serviceCancelledOnDate,
      serviceCancelledBy
    } = body;

    if (!cancellationDate) {
      return NextResponse.json({ error: 'cancellationDate is required' }, { status: 400 });
    }

    const cancelledOn = serviceCancelledOnDate || new Date().toISOString().substring(0, 10);
    const cancelledBy = serviceCancelledBy || 'API';

    // Check both 'companies' and 'leads' collections
    const companyRef = db.collection('companies').doc(companyId);
    const leadRef = db.collection('leads').doc(companyId);

    const [companySnap, leadSnap] = await Promise.all([
      companyRef.get(),
      leadRef.get()
    ]);

    if (!companySnap.exists && !leadSnap.exists) {
      return NextResponse.json({ error: 'Customer or Lead not found' }, { status: 404 });
    }

    const primarySnap = companySnap.exists ? companySnap : leadSnap;
    const currentData = primarySnap.data() || {};
    const companyName = currentData.companyName || 'Unknown Company';
    const todayStr = new Date().toISOString().substring(0, 10);
    const normalizedCancelDate = String(cancellationDate).trim().substring(0, 10);
    const isFutureCancellation = Boolean(normalizedCancelDate && normalizedCancelDate > todayStr);
    const resolvedNsId = String(
      currentData.netsuiteId ||
      currentData.internalid ||
      currentData.internalId ||
      (/^\d+$/.test(String(companyId).trim()) ? String(companyId).trim() : '')
    ).trim();

    // Prepare update payload
    const updateData: any = {
      ...(isFutureCancellation
        ? {
          scheduledCancellation: {
            cancellationDate: normalizedCancelDate,
            netsuiteId: resolvedNsId,
            companyName,
            linkedSalesRep: currentData.salesRepAssigned || currentData.accountManagerAssigned || 'Unassigned',
            cancellationReason: cancellationReason || 'Other',
            cancellationReasonId: cancellationReasonId || '',
            cancellationTheme: cancellationTheme || '',
            cancellationThemeId: cancellationThemeId || '',
            cancellationCategory: cancellationCategory || '',
            cancellationWhyId: cancellationWhyId || '',
            notes: notes || '',
            processedBy: cancelledBy,
            processedAt: new Date().toISOString(),
          },
        }
        : {
          customerStatus: 'Lost Customer',
          status: 'Lost Customer',
          scheduledCancellation: null,
        }),
      cancellationdate: cancellationDate,
      cancellationDate: cancellationDate,
      cancellationReason: cancellationReason || 'Other',
      cancellationReasonId: cancellationReasonId || '',
      cancellationTheme: cancellationTheme || '',
      cancellationThemeId: cancellationThemeId || '',
      cancellationCategory: cancellationCategory || '',
      cancellationWhyId: cancellationWhyId || '',
      cancellationRequested: false,
      cancellationProcessedAt: new Date().toISOString(),
      cancellationProcessedBy: cancelledBy,
      serviceCancelledOnDate: cancelledOn,
      serviceCancelledBy: cancelledBy,
      updatedAt: FieldValue.serverTimestamp()
    };

    const cancelGuardResult = guardAgainstExternalCancellationOverwrite(updateData, currentData);
    const hasLockedReason = hasExistingCancellationReason(currentData);

    const activityText = isFutureCancellation
      ? `Customer cancellation scheduled via API by ${cancelledBy} for ${cancellationDate} (customer will be marked as Lost Customer and deactivated in MailPlus on ${cancellationDate}). Reason: ${cancellationReason || 'Other'}. Theme: ${cancellationTheme || 'None'}.`
      : `Customer marked as Lost via API by ${cancelledBy}. Reason: ${cancellationReason || 'Other'}. Theme: ${cancellationTheme || 'None'}. Stop Date: ${cancellationDate}. Service Cancelled On: ${cancelledOn}.`;

    if (companySnap.exists) {
      await companyRef.update(updateData);
      await companyRef.collection('activity').add({
        type: 'Update',
        date: new Date().toISOString(),
        notes: activityText,
        author: cancelledBy,
        syncedWithNetSuite: false
      });
    }

    if (leadSnap.exists) {
      await leadRef.update(updateData);
      await leadRef.collection('activity').add({
        type: 'Update',
        date: new Date().toISOString(),
        notes: activityText,
        author: cancelledBy,
        syncedWithNetSuite: false
      });
    }

    // Sync any pending cs_requests documents for this lead
    try {
      const pendingCsRequests = await db.collection('cs_requests')
        .where('leadId', '==', companyId)
        .where('status', '==', 'Pending')
        .get();

      for (const docSnap of pendingCsRequests.docs) {
        const csData = docSnap.data();
        const csLocked = hasLockedReason || hasExistingCancellationReason(csData);
        await docSnap.ref.update({
          status: 'Cancelled',
          ...(!csLocked
            ? {
              trueServiceCancellationDate: cancellationDate,
              cancellationTheme: cancellationTheme || '',
              cancellationThemeId: cancellationThemeId || '',
              cancellationWhy: cancellationCategory || '',
              cancellationWhyId: cancellationWhyId || '',
              cancellationReason: cancellationReason || 'Other',
              cancellationReasonId: cancellationReasonId || '',
            }
            : {}),
          notes: notes || csData.notes || '',
          processedBy: cancelledBy,
          processedAt: new Date().toISOString(),
          updatedAt: FieldValue.serverTimestamp()
        });
      }
    } catch (csErr) {
      console.warn('[Companies Lost Route] Error updating pending cs_requests:', csErr);
    }

    await syncCsOutcomeToAccountsEnquiry({
      leadId: companyId,
      outcome: 'cancelled',
      actor: cancelledBy,
      notes: notes || cancellationReason || 'Marked as Lost / Cancelled by Customer Success',
    });

    // Record or update the cancellation in the 'cancellations' collection
    const cancellationsRef = db.collection('cancellations');
    const existingCancellations = await cancellationsRef
      .where('leadId', '==', companyId)
      .get();

    // Check if there is an existing cancellation for this company within the last 45 days or in Pending status (never overwrite Saved records)
    const pendingDoc = existingCancellations.docs.find(d => d.data().status === 'Pending');
    const recentDoc = pendingDoc || existingCancellations.docs.find(d => {
      if (d.data().status === 'Saved') return false;
      const dTime = new Date(d.data().requestedDate || d.data().processedAt || d.data().createdAt?.toDate?.() || 0).getTime();
      return Math.abs(Date.now() - dTime) < 45 * 24 * 60 * 60 * 1000;
    });

    if (recentDoc) {
      const cData = recentDoc.data();
      const cancelDocLocked = hasLockedReason || hasExistingCancellationReason(cData) || cancelGuardResult.prevented;
      await recentDoc.ref.update({
        status: 'Cancelled',
        franchisee: cData.franchisee && cData.franchisee !== 'Unassigned' ? cData.franchisee : (currentData.franchisee || currentData.franchiseeName || 'Unassigned'),
        ...(!cancelDocLocked
          ? {
            cancellationDate: cancellationDate || cData.cancellationDate,
            trueServiceCancellationDate: cancellationDate || cData.trueServiceCancellationDate,
            cancellationReason: cancellationReason || cData.cancellationReason || 'Other',
            cancellationReasonId: cancellationReasonId || cData.cancellationReasonId || '',
            cancellationTheme: cancellationTheme || cData.cancellationTheme || '',
            cancellationThemeId: cancellationThemeId || cData.cancellationThemeId || '',
            cancellationWhyId: cancellationWhyId || cData.cancellationWhyId || '',
            cancellationCategory: cancellationCategory || cData.cancellationCategory || '',
            serviceCancelledOnDate: cancelledOn || cData.serviceCancelledOnDate,
            serviceCancelledBy: cancelledBy || cData.serviceCancelledBy,
          }
          : {}),
        notes: notes ? (cData.notes && !cData.notes.includes(notes) ? `${cData.notes}\n${notes}` : (cData.notes || notes)) : (cData.notes || ''),
        processedBy: cData.processedBy && cData.processedBy !== 'API' ? cData.processedBy : cancelledBy,
        processedAt: cData.processedAt || new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp()
      });
    } else {
      await cancellationsRef.add({
        leadId: companyId,
        franchisee: currentData.franchisee || currentData.franchiseeName || 'Unassigned',
        companyName,
        contactName: currentData.contacts?.[0]?.name || '',
        contactEmail: currentData.customerServiceEmail || '',
        contactPhone: currentData.customerPhone || '',
        requestedDate: new Date().toISOString(),
        cancellationDate,
        trueServiceCancellationDate: cancellationDate,
        cancellationReason: cancellationReason || 'Other',
        cancellationReasonId: cancellationReasonId || '',
        cancellationTheme: cancellationTheme || '',
        cancellationThemeId: cancellationThemeId || '',
        cancellationWhyId: cancellationWhyId || '',
        cancellationCategory: cancellationCategory || '',
        status: 'Cancelled',
        originalServices: currentData.services || [],
        notes: notes || '',
        serviceCancelledOnDate: cancelledOn,
        serviceCancelledBy: cancelledBy,
        processedBy: cancelledBy,
        processedAt: new Date().toISOString(),
        createdAt: FieldValue.serverTimestamp()
      });
    }

    // Send franchisee notification email
    try {
      const { sendFranchiseeCancellationOutcomeEmail } = await import('@/lib/cancellation-franchisee-email');
      await sendFranchiseeCancellationOutcomeEmail({
        outcome: 'Cancelled',
        leadId: companyId,
        companyName,
        cancellationTheme: cancellationTheme || '',
        cancellationWhy: cancellationCategory || '',
        cancellationReason: cancellationReason || 'Other',
        cancellationDate,
        trueServiceCancellationDate: cancellationDate,
        cancellationNotes: notes || '',
        processedBy: cancelledBy,
      });
    } catch (franEmailErr) {
      console.error('[Companies Lost Route] Error sending franchisee cancellation notification email:', franEmailErr);
    }

    // If cancellation date is today or earlier, deactivate in MailPlus and run LPO cancellation cascade immediately
    if (!isFutureCancellation) {
      try {
        const { deactivateMailPlusCustomerOnServer } = await import(
          '@/services/mailplus-customer-deactivation-server'
        );
        await deactivateMailPlusCustomerOnServer({
          leadId: companyId,
          nsId: resolvedNsId || undefined,
          triggeredBy: cancelledBy,
        });
      } catch (mpErr) {
        console.error('[Companies Lost Route] Error deactivating customer in MailPlus:', mpErr);
      }

      try {
        const { processLpoCancellationCascade } = await import('@/services/lpo-cancellation-cascade-server');
        await processLpoCancellationCascade({
          leadId: companyId,
          nsId: resolvedNsId || undefined,
          companyName,
          cancellationReason: cancellationReason || 'Customer Cancelled',
          cancelledBy
        });
      } catch (cascadeErr) {
        console.error('[Companies Lost Route] Error running LPO cancellation cascade:', cascadeErr);
      }
    }

    return NextResponse.json({
      success: true,
      message: isFutureCancellation
        ? `Customer cancellation scheduled for ${cancellationDate}.`
        : 'Customer successfully marked as lost.',
      id: companyId
    });

  } catch (error: any) {
    console.error('Error marking customer as lost via API:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  return PATCH(req, { params });
}
