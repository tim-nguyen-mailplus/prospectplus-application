import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { requireUser } from '@/lib/api-auth';
import { calculateMonthlyValue } from '@/lib/mrr';
import { syncCsOutcomeToAccountsEnquiry } from '@/lib/accounts-enquiry-server';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { isOpenEnquiry } from '@/lib/accounts-enquiry-helper';
import type { AccountsEnquiry } from '@/lib/accounts-enquiry-types';
import type { CsAmEscalation, ServiceSelection } from '@/lib/types';

export const dynamic = 'force-dynamic';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

function getSydneyDateStr(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Australia/Sydney',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function findLinkedEnquiries(params: {
  sourceEnquiryId?: string;
  csRequestId: string;
  leadId?: string;
}): Promise<FirebaseFirestore.DocumentSnapshot[]> {
  const matched = new Map<string, FirebaseFirestore.DocumentSnapshot>();
  const col = adminDb.collection('accounts_enquiries');

  if (params.sourceEnquiryId) {
    const snap = await col.doc(params.sourceEnquiryId).get().catch(() => null);
    if (snap?.exists) matched.set(snap.id, snap);
  }
  if (params.csRequestId) {
    const snap = await col.where('csRequestDocId', '==', params.csRequestId).get().catch(() => null);
    snap?.docs.forEach((d) => matched.set(d.id, d));
  }
  if (matched.size === 0 && params.leadId) {
    const snap = await col.where('leadId', '==', params.leadId).get().catch(() => null);
    snap?.docs.forEach((d) => {
      const data = d.data() as Omit<AccountsEnquiry, 'id'>;
      if (isOpenEnquiry({ status: data.status })) {
        matched.set(d.id, d);
      }
    });
  }
  return Array.from(matched.values());
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ requestId: string }> }
) {
  const { user, errorResponse } = await requireUser(req, {
    allowedRoles: [
      'Account Manager',
      'Account Managers',
      'admin',
      'superadmin',
      'super user',
      'Customer Success',
    ],
  });
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const { requestId: rawRequestId } = await context.params;
    const requestId = decodeURIComponent(String(rawRequestId || '')).trim();
    if (!requestId) {
      return NextResponse.json({ success: false, error: 'requestId is required' }, { status: 400 });
    }

    const body = await req.json();
    const mode = String(body?.mode || 'apply_changes');

    const reqRef = adminDb.collection('cs_requests').doc(requestId);
    const reqSnap = await reqRef.get();
    const cancelRef = adminDb.collection('cancellations').doc(requestId);
    const cancelSnap = await cancelRef.get();

    if (!reqSnap.exists && !cancelSnap.exists) {
      return NextResponse.json({ success: false, error: 'CS Request not found' }, { status: 404 });
    }

    const primarySnap = reqSnap.exists ? reqSnap : cancelSnap;
    const reqData = primarySnap.data() || {};
    const leadId = String(reqData.leadId || '').trim();
    const companyName = String(reqData.companyName || 'Customer').trim();
    const sourceEnquiryId = reqData.sourceEnquiryId ? String(reqData.sourceEnquiryId).trim() : undefined;
    const existingEscalation = (reqData.amEscalation || {}) as Partial<CsAmEscalation>;

    const nowIso = new Date().toISOString();
    const actorName =
      user.userProfile?.displayName ||
      user.userProfile?.name ||
      user.email ||
      'Account Manager';
    const actorEmail = user.email || '';

    if (mode === 'link_resell_scf') {
      const scfId = String(body?.scfId || '').trim();
      const notes = String(body?.notes || '').trim();
      const nextEscalation: CsAmEscalation = {
        status: 'in_progress',
        escalatedAt: existingEscalation.escalatedAt || nowIso,
        escalatedBy: existingEscalation.escalatedBy || 'Customer Success',
        escalatedByEmail: existingEscalation.escalatedByEmail,
        assignedAmName: existingEscalation.assignedAmName || actorName,
        assignedAmEmail: existingEscalation.assignedAmEmail || actorEmail,
        reasons: existingEscalation.reasons || [],
        notes: existingEscalation.notes || '',
        resolutionAction: 'resell_scf_sent',
        scfId: scfId || existingEscalation.scfId,
        resolutionNotes: notes || existingEscalation.resolutionNotes,
      };

      const outreachEntry = {
        id: makeId('cs_am_scf'),
        channel: 'note',
        timestamp: nowIso,
        actor: actorName,
        actorEmail,
        category: 'AM Resell SCF Sent',
        summary: `AM (${actorName}) sent Resell SCF quote${scfId ? ` (${scfId})` : ''}`,
        details: notes || undefined,
      };

      const updatePayload = {
        amEscalation: nextEscalation,
        ...(scfId ? { scfId, isResell: true } : {}),
        outreachHistory: FieldValue.arrayUnion(outreachEntry),
        updatedAt: nowIso,
      };

      await Promise.all([
        reqSnap.exists ? reqRef.update(updatePayload) : Promise.resolve(),
        cancelSnap.exists ? cancelRef.update(updatePayload) : Promise.resolve(),
      ]);

      const linkedEnquiries = await findLinkedEnquiries({ sourceEnquiryId, csRequestId: requestId, leadId });
      for (const docSnap of linkedEnquiries) {
        const enquiry = docSnap.data() as Omit<AccountsEnquiry, 'id'>;
        await docSnap.ref.update({
          amTrack: {
            ...(enquiry.amTrack || { enabled: true }),
            enabled: true,
            status: 'in_progress',
          },
          updatedAt: nowIso,
          timeline: [
            ...(enquiry.timeline || []),
            {
              id: makeId('tl'),
              timestamp: nowIso,
              action: `AM (${actorName}) sent Resell SCF Quote`,
              actor: actorName,
              details: scfId ? `SCF ID: ${scfId}` : undefined,
            },
          ],
        });
      }

      return NextResponse.json({ success: true, amEscalation: nextEscalation });
    }

    if (mode === 'return_to_cs') {
      const resolutionNotes = String(body?.resolutionNotes || '').trim();
      const nextEscalation: CsAmEscalation = {
        status: 'returned_to_cs',
        escalatedAt: existingEscalation.escalatedAt || nowIso,
        escalatedBy: existingEscalation.escalatedBy || 'Customer Success',
        escalatedByEmail: existingEscalation.escalatedByEmail,
        assignedAmName: existingEscalation.assignedAmName || actorName,
        assignedAmEmail: existingEscalation.assignedAmEmail || actorEmail,
        reasons: existingEscalation.reasons || [],
        notes: existingEscalation.notes || '',
        resolvedAt: nowIso,
        resolvedBy: actorName,
        resolutionAction: 'returned_to_cs',
        resolutionNotes,
      };

      const outreachEntry = {
        id: makeId('cs_am_ret'),
        channel: 'note',
        timestamp: nowIso,
        actor: actorName,
        actorEmail,
        category: 'Returned to CS',
        summary: `AM (${actorName}) handed request back to CS`,
        details: resolutionNotes || undefined,
      };

      const updatePayload = {
        status: 'In Progress',
        amEscalation: nextEscalation,
        outreachHistory: FieldValue.arrayUnion(outreachEntry),
        updatedAt: nowIso,
      };

      await Promise.all([
        reqSnap.exists ? reqRef.update(updatePayload) : Promise.resolve(),
        cancelSnap.exists ? cancelRef.update(updatePayload) : Promise.resolve(),
      ]);

      const linkedEnquiries = await findLinkedEnquiries({ sourceEnquiryId, csRequestId: requestId, leadId });
      for (const docSnap of linkedEnquiries) {
        const enquiry = docSnap.data() as Omit<AccountsEnquiry, 'id'>;
        await docSnap.ref.update({
          status: 'sarah_cancellation_risk',
          owner: 'Sarah',
          colorCode: 'red',
          currentHandler: enquiry.assignedCsUserName || 'Sarah Hart',
          amTrack: {
            ...(enquiry.amTrack || { enabled: true }),
            enabled: true,
            status: 'resolved',
            outcome: 'returned_to_cs',
            resolvedAt: nowIso,
            resolvedBy: actorName,
          },
          updatedAt: nowIso,
          timeline: [
            ...(enquiry.timeline || []),
            {
              id: makeId('tl'),
              timestamp: nowIso,
              action: `AM (${actorName}) returned escalation to CS`,
              actor: actorName,
              details: resolutionNotes || undefined,
            },
          ],
        });
      }

      return NextResponse.json({ success: true, amEscalation: nextEscalation });
    }

    // mode === 'apply_changes'
    const updatedServices: ServiceSelection[] | undefined = Array.isArray(body?.updatedServices)
      ? body.updatedServices
      : undefined;
    const effectiveDate = String(body?.effectiveDate || getSydneyDateStr()).trim();
    const resolutionNotes = String(body?.resolutionNotes || '').trim();
    const finalizeRequest = body?.finalizeRequest !== false;
    const outcome: 'service_change' | 'saved' =
      body?.outcome === 'saved' ? 'saved' : 'service_change';
    const rawFsRate = body?.newFuelSurchargeRate;
    const hasNewFsRate =
      rawFsRate !== undefined && rawFsRate !== null && String(rawFsRate).trim() !== '';
    const newFsRate = hasNewFsRate ? Number(rawFsRate) : undefined;

    if (newFsRate !== undefined && (Number.isNaN(newFsRate) || newFsRate < 0 || newFsRate > 100)) {
      return NextResponse.json(
        { success: false, error: 'newFuelSurchargeRate must be between 0 and 100' },
        { status: 400 }
      );
    }

    const compRef = leadId ? adminDb.collection('companies').doc(leadId) : null;
    const leadRef = leadId ? adminDb.collection('leads').doc(leadId) : null;
    const [compSnap, leadSnap] = await Promise.all([
      compRef ? compRef.get() : Promise.resolve(null),
      leadRef ? leadRef.get() : Promise.resolve(null),
    ]);

    const currentCompanyData = (compSnap?.exists ? compSnap.data() : leadSnap?.data()) || {};
    const currentServices: ServiceSelection[] = Array.isArray(currentCompanyData.services)
      ? currentCompanyData.services
      : Array.isArray(reqData.originalServices)
      ? reqData.originalServices
      : [];

    const previousMRR = calculateMonthlyValue(
      { services: currentServices, customerStatus: 'Won' },
      true
    );
    const nextServices = updatedServices || currentServices;
    const newMRR = calculateMonthlyValue(
      { services: nextServices, customerStatus: 'Won' },
      true
    );
    const mrrDelta = Number((newMRR - previousMRR).toFixed(2));
    const todayStr = getSydneyDateStr();
    const isFutureEffective = Boolean(effectiveDate && effectiveDate > todayStr);

    const changeSummaries: string[] = [];

    if (updatedServices && leadId) {
      if (isFutureEffective) {
        const scheduledPayload = {
          scheduledServiceChange: {
            services: updatedServices,
            effectiveDate,
            csRequestId: requestId,
            updatedBy: actorName,
            updatedAt: nowIso,
            previousMRR,
            newMRR,
          },
          serviceChangeRequested: finalizeRequest ? false : true,
          updatedAt: nowIso,
        };
        await Promise.all([
          compSnap?.exists && compRef ? compRef.update(scheduledPayload) : Promise.resolve(),
          leadSnap?.exists && leadRef ? leadRef.update(scheduledPayload) : Promise.resolve(),
        ]);
        changeSummaries.push(`Scheduled service/rate change for ${effectiveDate} (MRR $${previousMRR.toFixed(2)} -> $${newMRR.toFixed(2)})`);
      } else {
        const historyEntry = {
          updatedAt: nowIso,
          updatedBy: actorName,
          effectiveDate,
          csRequestId: requestId,
          previousServices: currentServices,
          updatedServices,
          previousMRR,
          newMRR,
        };
        const livePayload = {
          services: updatedServices,
          monthlyValue: newMRR,
          mrr: newMRR,
          estimatedMrr: newMRR,
          lastServiceChangeDate: nowIso,
          serviceChangeRequested: false,
          scheduledServiceChange: null,
          serviceHistory: FieldValue.arrayUnion(historyEntry),
          updatedAt: nowIso,
        };
        await Promise.all([
          compSnap?.exists && compRef ? compRef.update(livePayload) : Promise.resolve(),
          leadSnap?.exists && leadRef ? leadRef.update(livePayload) : Promise.resolve(),
        ]);
        changeSummaries.push(`Updated services/rates effective ${effectiveDate} (MRR $${previousMRR.toFixed(2)} -> $${newMRR.toFixed(2)})`);
      }
    }

    let fsChangeRequested = false;
    const currentFsValue = currentCompanyData.serviceFuelSurchargeValue;
    if (
      newFsRate !== undefined &&
      leadId &&
      Number(currentFsValue) !== newFsRate
    ) {
      fsChangeRequested = true;
      changeSummaries.push(`Requested Fuel Surcharge (FS) change to ${newFsRate}% (emailed mailplusit@mailplus.com.au)`);
    }

    const appliedChangesSummary =
      changeSummaries.join(' | ') || resolutionNotes || 'Reviewed by Account Manager';

    const nextStatus = finalizeRequest
      ? outcome === 'saved'
        ? 'Saved'
        : 'Service Change Processed'
      : 'In Progress';

    const nextEscalation: CsAmEscalation = {
      status: finalizeRequest ? 'resolved' : 'returned_to_cs',
      escalatedAt: existingEscalation.escalatedAt || nowIso,
      escalatedBy: existingEscalation.escalatedBy || 'Customer Success',
      escalatedByEmail: existingEscalation.escalatedByEmail,
      assignedAmName: existingEscalation.assignedAmName || actorName,
      assignedAmEmail: existingEscalation.assignedAmEmail || actorEmail,
      reasons: existingEscalation.reasons || [],
      notes: existingEscalation.notes || '',
      resolvedAt: nowIso,
      resolvedBy: actorName,
      resolutionAction: finalizeRequest ? 'applied_by_am' : 'returned_to_cs',
      resolutionNotes,
      appliedChangesSummary,
    };

    const outreachEntry = {
      id: makeId('cs_am_res'),
      channel: 'note',
      timestamp: nowIso,
      actor: actorName,
      actorEmail,
      category: finalizeRequest ? 'AM Applied Changes' : 'AM Proposed & Returned to CS',
      summary: `${actorName}: ${appliedChangesSummary}`,
      details: resolutionNotes || undefined,
    };

    const csUpdatePayload: Record<string, any> = {
      status: nextStatus,
      amEscalation: nextEscalation,
      previousMRR,
      newMRR,
      mrrDelta,
      ...(updatedServices ? { updatedServices } : {}),
      ...(newFsRate !== undefined ? { newFuelSurchargeRate: newFsRate } : {}),
      ...(finalizeRequest ? { processedBy: actorName, processedByEmail: actorEmail, processedAt: nowIso } : {}),
      outreachHistory: FieldValue.arrayUnion(outreachEntry),
      updatedAt: nowIso,
    };

    await Promise.all([
      reqSnap.exists ? reqRef.update(csUpdatePayload) : Promise.resolve(),
      cancelSnap.exists ? cancelRef.update(csUpdatePayload) : Promise.resolve(),
    ]);

    if (leadId) {
      const activityPayload = {
        type: 'Note',
        date: nowIso,
        author: actorName,
        notes: `[AM Escalation ${finalizeRequest ? 'Resolved' : 'Handed Back to CS'}] ${appliedChangesSummary}${resolutionNotes ? `\nNotes: ${resolutionNotes}` : ''}`,
        csRequestId: requestId,
      };
      await Promise.all([
        compSnap?.exists && compRef ? compRef.collection('activity').add(activityPayload) : Promise.resolve(),
        leadSnap?.exists && leadRef ? leadRef.collection('activity').add(activityPayload) : Promise.resolve(),
      ]);
    }

    if (finalizeRequest) {
      await syncCsOutcomeToAccountsEnquiry({
        leadId,
        csRequestDocId: requestId,
        outcome,
        actor: actorName,
        notes: resolutionNotes || appliedChangesSummary,
        previousMrr: previousMRR,
        newMrr: newMRR,
        serviceChangeSummary: appliedChangesSummary,
        finalSurchargeRate: newFsRate,
      });
    } else {
      const linkedEnquiries = await findLinkedEnquiries({ sourceEnquiryId, csRequestId: requestId, leadId });
      for (const docSnap of linkedEnquiries) {
        const enquiry = docSnap.data() as Omit<AccountsEnquiry, 'id'>;
        await docSnap.ref.update({
          status: 'sarah_cancellation_risk',
          owner: 'Sarah',
          colorCode: 'red',
          currentHandler: enquiry.assignedCsUserName || 'Sarah Hart',
          amTrack: {
            ...(enquiry.amTrack || { enabled: true }),
            enabled: true,
            status: 'resolved',
            outcome: 'returned_to_cs',
            resolvedAt: nowIso,
            resolvedBy: actorName,
          },
          ...(newFsRate !== undefined ? { finalSurchargeRate: newFsRate } : {}),
          updatedAt: nowIso,
          timeline: [
            ...(enquiry.timeline || []),
            {
              id: makeId('tl'),
              timestamp: nowIso,
              action: `AM (${actorName}) updated & returned to CS`,
              actor: actorName,
              details: appliedChangesSummary,
            },
          ],
        });
      }
    }

    // Notify IT & CS of applied changes / FS change request
    if (updatedServices || fsChangeRequested) {
      const csNotifyEmail = existingEscalation.escalatedByEmail || 'sarah.hart@mailplus.com.au';
      try {
        await sendPhysicalEmail({
          to: 'mailplusit@mailplus.com.au',
          cc: [csNotifyEmail, actorEmail].filter(Boolean).join(', '),
          customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
          subject: fsChangeRequested
            ? `[AM Action / FS Change Request] ${companyName} (Effective ${effectiveDate})`
            : `[AM Service/Rate Update] ${companyName} (Effective ${effectiveDate})`,
          html: `
            <div style="font-family: Inter, system-ui, sans-serif; color: #1e293b; max-width: 600px;">
              <h2 style="color: #095c7b;">AM Escalation Update — ${companyName}</h2>
              <p><strong>Submitted By:</strong> ${actorName} (${actorEmail})</p>
              <p><strong>Effective Date:</strong> ${effectiveDate}${isFutureEffective ? ' (Scheduled)' : ' (Immediate)'}</p>
              <p><strong>Summary:</strong> ${appliedChangesSummary}</p>
              ${
                fsChangeRequested
                  ? `<div style="background: #fffbeb; border: 1px solid #fcd34d; border-radius: 8px; padding: 12px 14px; margin: 12px 0;">
                      <strong>Fuel Surcharge (FS) Change Request (IT Action Required):</strong><br />
                      Current FS: ${currentFsValue ?? 'Default'}% &rarr; Requested FS: <strong>${newFsRate}%</strong>
                    </div>`
                  : ''
              }
              ${resolutionNotes ? `<p><strong>Notes:</strong> ${resolutionNotes}</p>` : ''}
            </div>
          `,
          skipTracking: true,
        });
      } catch (emailErr) {
        console.warn('[POST /api/cs-requests/[requestId]/am-resolve] Email notify failed:', emailErr);
      }
    }

    return NextResponse.json({
      success: true,
      status: nextStatus,
      amEscalation: nextEscalation,
      previousMRR,
      newMRR,
      fsChangeRequested,
      appliedChangesSummary,
    });
  } catch (error: any) {
    console.error('[POST /api/cs-requests/[requestId]/am-resolve] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to resolve AM escalation' },
      { status: 500 }
    );
  }
}
