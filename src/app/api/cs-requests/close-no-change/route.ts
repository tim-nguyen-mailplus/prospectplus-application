import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { requireUser } from '@/lib/api-auth';
import { syncCsOutcomeToAccountsEnquiry } from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

/**
 * Closes a CS Request (Cancellation or Service Change) as "Closed (No Change)"
 * when the request was an enquiry that has been answered with no changes to
 * services, rates, or customer status (and NOT counted as a retention Save).
 */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req, {
    allowedRoles: [
      'admin',
      'superadmin',
      'super user',
      'Customer Success',
      'Marketing Manager',
      'Account Manager',
    ],
  });
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const requestId = String(body?.requestId || '').trim();
    const preferredCollection =
      body?.sourceCollection === 'cancellations' ? 'cancellations' : 'cs_requests';
    const trimmedNotes = String(body?.notes || '').trim();

    if (!requestId) {
      return NextResponse.json(
        { success: false, error: 'requestId is required' },
        { status: 400 }
      );
    }
    if (!trimmedNotes) {
      return NextResponse.json(
        {
          success: false,
          error: 'Resolution notes are required when closing with no changes.',
        },
        { status: 400 }
      );
    }

    const actorName =
      String(body?.actorName || '').trim() ||
      (user as any).displayName ||
      user.email ||
      'Customer Success';
    const nowIso = new Date().toISOString();

    let primaryRef = adminDb.collection(preferredCollection).doc(requestId);
    let primarySnap = await primaryRef.get();
    if (!primarySnap.exists) {
      const fallbackCollection =
        preferredCollection === 'cs_requests' ? 'cancellations' : 'cs_requests';
      const fallbackRef = adminDb.collection(fallbackCollection).doc(requestId);
      const fallbackSnap = await fallbackRef.get();
      if (fallbackSnap.exists) {
        primaryRef = fallbackRef;
        primarySnap = fallbackSnap;
      }
    }

    if (!primarySnap.exists) {
      return NextResponse.json(
        { success: false, error: 'CS request not found' },
        { status: 404 }
      );
    }

    const reqData = primarySnap.data() || {};
    const leadId = String(body?.leadId || reqData.leadId || '').trim();

    // Collect primary + mirrored docs in cs_requests and cancellations
    const docsToUpdate = new Map<string, FirebaseFirestore.DocumentReference>();
    docsToUpdate.set(`${primaryRef.parent.id}/${primaryRef.id}`, primaryRef);

    let csRequestDocId: string | undefined =
      primaryRef.parent.id === 'cs_requests' ? primaryRef.id : undefined;
    let cancellationDocId: string | undefined =
      primaryRef.parent.id === 'cancellations' ? primaryRef.id : undefined;

    if (primaryRef.parent.id === 'cs_requests') {
      const linkedCancelSnap = await adminDb
        .collection('cancellations')
        .where('csRequestId', '==', primaryRef.id)
        .get()
        .catch(() => null);
      linkedCancelSnap?.docs.forEach((d) => {
        docsToUpdate.set(`cancellations/${d.id}`, d.ref);
        if (!cancellationDocId) cancellationDocId = d.id;
      });
      if (reqData.cancellationDocId) {
        const directCancelRef = adminDb
          .collection('cancellations')
          .doc(String(reqData.cancellationDocId));
        const directCancelSnap = await directCancelRef.get().catch(() => null);
        if (directCancelSnap?.exists) {
          docsToUpdate.set(`cancellations/${directCancelSnap.id}`, directCancelRef);
          if (!cancellationDocId) cancellationDocId = directCancelSnap.id;
        }
      }
    } else if (reqData.csRequestId) {
      const linkedCsRef = adminDb
        .collection('cs_requests')
        .doc(String(reqData.csRequestId));
      const linkedCsSnap = await linkedCsRef.get().catch(() => null);
      if (linkedCsSnap?.exists) {
        docsToUpdate.set(`cs_requests/${linkedCsSnap.id}`, linkedCsRef);
        if (!csRequestDocId) csRequestDocId = linkedCsSnap.id;
      }
    }

    const existingNotes = String(reqData.notes || reqData.cancellationNotes || '').trim();
    const mergedNotes =
      existingNotes && !existingNotes.includes(trimmedNotes)
        ? `${existingNotes}\n[Closed (No Change)]: ${trimmedNotes}`
        : trimmedNotes;

    const requestUpdatePayload = {
      status: 'Closed (No Change)',
      closedReason: 'enquiry_answered_no_change',
      mrrSaved: 0,
      notes: mergedNotes,
      processedBy: actorName,
      processedAt: nowIso,
      updatedAt: FieldValue.serverTimestamp(),
    };

    await Promise.all(
      Array.from(docsToUpdate.values()).map((ref) => ref.update(requestUpdatePayload))
    );

    // Clear pending cancellation/service-change flags on company & lead without altering services or MRR
    if (leadId) {
      const [compSnap, leadSnap] = await Promise.all([
        adminDb.collection('companies').doc(leadId).get(),
        adminDb.collection('leads').doc(leadId).get(),
      ]);

      const updatedPaths = new Set<string>();
      for (const snap of [compSnap, leadSnap]) {
        if (!snap.exists || updatedPaths.has(snap.ref.path)) continue;
        updatedPaths.add(snap.ref.path);

        const docData = snap.data() || {};
        const docUpdates: Record<string, any> = {
          cancellationRequested: false,
          cancellationReminderSent: false,
          serviceChangeRequested: false,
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

      const activityTargetRef = compSnap.exists
        ? compSnap.ref
        : leadSnap.exists
        ? leadSnap.ref
        : null;
      if (activityTargetRef) {
        await activityTargetRef.collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: `CS Request (#${requestId}) closed with no changes (Enquiry Answered) by ${actorName}. Notes: ${trimmedNotes}`,
          author: actorName,
          syncedWithNetSuite: false,
        });
      }
    }

    await syncCsOutcomeToAccountsEnquiry({
      leadId: leadId || undefined,
      csRequestDocId,
      cancellationDocId,
      outcome: 'closed_no_change',
      actor: actorName,
      notes: trimmedNotes,
    });

    return NextResponse.json({
      success: true,
      status: 'Closed (No Change)',
      message: 'CS Request closed with no changes (Enquiry Answered).',
    });
  } catch (error: any) {
    console.error('[POST /api/cs-requests/close-no-change] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to close request' },
      { status: 500 }
    );
  }
}
