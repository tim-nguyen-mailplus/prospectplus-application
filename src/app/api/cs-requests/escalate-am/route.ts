import { NextRequest, NextResponse } from 'next/server';
import { FieldValue } from 'firebase-admin/firestore';
import { adminDb } from '@/services/firebase-server';
import { requireUser } from '@/lib/api-auth';
import { sendPhysicalEmail } from '@/lib/email-dispatcher';
import { isOpenEnquiry } from '@/lib/accounts-enquiry-helper';
import type { AccountsEnquiry, AmTrackState } from '@/lib/accounts-enquiry-types';
import type { CsAmEscalation } from '@/lib/types';

export const dynamic = 'force-dynamic';

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function findLinkedEnquiryDocs(params: {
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

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req, {
    allowedRoles: [
      'admin',
      'superadmin',
      'super user',
      'Customer Success',
      'Marketing Manager',
    ],
  });
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const requestId = String(body?.requestId || '').trim();
    const assignedAmName = String(body?.assignedAmName || '').trim();
    const assignedAmEmail = String(body?.assignedAmEmail || '').trim().toLowerCase();
    const assignedAmUid = body?.assignedAmUid ? String(body.assignedAmUid).trim() : undefined;
    const reasons: string[] = Array.isArray(body?.reasons)
      ? body.reasons.map((r: any) => String(r).trim()).filter(Boolean)
      : [];
    const notes = String(body?.notes || '').trim();

    if (!requestId || !assignedAmName || !assignedAmEmail) {
      return NextResponse.json(
        { success: false, error: 'requestId, assignedAmName, and assignedAmEmail are required' },
        { status: 400 }
      );
    }

    const reqRef = adminDb.collection('cs_requests').doc(requestId);
    const reqSnap = await reqRef.get();
    const cancelRef = adminDb.collection('cancellations').doc(requestId);
    const cancelSnap = await cancelRef.get();

    if (!reqSnap.exists && !cancelSnap.exists) {
      return NextResponse.json(
        { success: false, error: 'CS Request not found' },
        { status: 404 }
      );
    }

    const primarySnap = reqSnap.exists ? reqSnap : cancelSnap;
    const reqData = primarySnap.data() || {};
    const leadId = String(reqData.leadId || '').trim();
    const companyName = String(reqData.companyName || 'Customer').trim();
    const sourceEnquiryId = reqData.sourceEnquiryId ? String(reqData.sourceEnquiryId).trim() : undefined;

    const nowIso = new Date().toISOString();
    const actorName =
      user.userProfile?.displayName ||
      user.userProfile?.name ||
      user.email ||
      'Customer Success';
    const actorEmail = user.email || '';

    const amEscalation: CsAmEscalation = {
      status: 'pending',
      escalatedAt: nowIso,
      escalatedBy: actorName,
      escalatedByEmail: actorEmail,
      assignedAmName,
      assignedAmEmail,
      ...(assignedAmUid ? { assignedAmUid } : {}),
      reasons,
      notes,
    };

    const outreachEntry = {
      id: makeId('cs_am_esc'),
      channel: 'note',
      timestamp: nowIso,
      actor: actorName,
      actorEmail,
      category: 'Escalated to AM',
      summary: `Escalated to AM: ${assignedAmName}${reasons.length ? ` (${reasons.join(', ')})` : ''}`,
      details: notes || undefined,
    };

    const csUpdatePayload = {
      status: 'Escalated to AM',
      amEscalation,
      outreachHistory: FieldValue.arrayUnion(outreachEntry),
      updatedAt: nowIso,
    };

    await Promise.all([
      reqSnap.exists ? reqRef.update(csUpdatePayload) : Promise.resolve(),
      cancelSnap.exists ? cancelRef.update(csUpdatePayload) : Promise.resolve(),
    ]);

    // Log activity on companies/leads
    if (leadId) {
      const compRef = adminDb.collection('companies').doc(leadId);
      const leadRef = adminDb.collection('leads').doc(leadId);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);
      const activityPayload = {
        type: 'Note',
        date: nowIso,
        author: actorName,
        notes: `[CS Escalated to AM: ${assignedAmName}] Reasons: ${reasons.join(', ') || 'Rate/Service discussion'}${notes ? `\nNotes: ${notes}` : ''}`,
        csRequestId: requestId,
      };
      await Promise.all([
        compSnap.exists ? compRef.collection('activity').add(activityPayload) : Promise.resolve(),
        leadSnap.exists ? leadRef.collection('activity').add(activityPayload) : Promise.resolve(),
      ]);
    }

    // Sync to linked accounts_enquiries docs
    const linkedEnquiries = await findLinkedEnquiryDocs({
      sourceEnquiryId,
      csRequestId: requestId,
      leadId,
    });

    for (const docSnap of linkedEnquiries) {
      const enquiry = docSnap.data() as Omit<AccountsEnquiry, 'id'>;
      const amTrack: AmTrackState = {
        enabled: true,
        status: 'pending',
        assignedToName: assignedAmName,
        assignedToEmail: assignedAmEmail,
        ...(assignedAmUid ? { assignedToUid: assignedAmUid } : {}),
        escalatedAt: nowIso,
        escalatedBy: actorName,
        reasons,
        notes,
      };

      const nextCsTrack = enquiry.csTrack?.enabled
        ? { ...enquiry.csTrack, status: 'in_progress' as const }
        : enquiry.csTrack;

      const timelineEntry = {
        id: makeId('tl'),
        timestamp: nowIso,
        action: `Escalated from CS to AM (${assignedAmName})`,
        actor: actorName,
        details: [
          reasons.length ? `Reasons: ${reasons.join(', ')}` : '',
          notes ? `Notes: ${notes}` : '',
        ]
          .filter(Boolean)
          .join(' — '),
      };

      await docSnap.ref.update({
        status: 'am_followup',
        owner: 'AM',
        colorCode: 'amber',
        currentHandler: assignedAmName,
        accountManager: assignedAmName,
        accountManagerEmail: assignedAmEmail,
        amTrack,
        ...(nextCsTrack ? { csTrack: nextCsTrack } : {}),
        nextStepComments: notes
          ? `[Escalated to AM ${assignedAmName}] ${notes}`
          : `[Escalated to AM ${assignedAmName}] ${reasons.join(', ') || 'Rate & service review'}`,
        previousState: {
          status: enquiry.status,
          owner: enquiry.owner,
          colorCode: enquiry.colorCode,
          ...(enquiry.currentHandler ? { currentHandler: enquiry.currentHandler } : {}),
          ...(enquiry.isParallelOwnership !== undefined
            ? { isParallelOwnership: enquiry.isParallelOwnership }
            : {}),
          ...(enquiry.csTrack ? { csTrack: enquiry.csTrack } : {}),
          ...(enquiry.financeFranchiseeTrack
            ? { financeFranchiseeTrack: enquiry.financeFranchiseeTrack }
            : {}),
          ...(enquiry.amTrack ? { amTrack: enquiry.amTrack } : {}),
          actionLabel: `Escalated to AM (${assignedAmName})`,
          savedAt: nowIso,
        },
        updatedAt: nowIso,
        timeline: [...(enquiry.timeline || []), timelineEntry],
      });
    }

    // Send notification email to assigned AM
    const appOrigin =
      process.env.NEXT_PUBLIC_APP_URL ||
      req.headers.get('origin') ||
      'https://prospectplus.mailplus.com.au';
    const workspaceUrl = `${appOrigin}/account-manager/escalations/${encodeURIComponent(requestId)}`;

    try {
      await sendPhysicalEmail({
        to: assignedAmEmail,
        cc: actorEmail && actorEmail !== assignedAmEmail ? actorEmail : undefined,
        subject: `[AM Escalation] ${companyName} — Rate / Service Discussion Required`,
        customFrom: 'MailPlus Customer Service <customerservice@mailplus.com.au>',
        html: `
          <div style="font-family: Inter, system-ui, sans-serif; color: #1e293b; max-width: 600px;">
            <h2 style="color: #095c7b; margin-bottom: 8px;">CS Request Escalated to Account Manager</h2>
            <p>Hi ${assignedAmName},</p>
            <p><strong>${actorName}</strong> has escalated a Customer Success request for <strong>${companyName}</strong> to you for rate, service, or fuel surcharge discussion.</p>
            <div style="background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 12px 16px; margin: 16px 0;">
              <p style="margin: 4px 0;"><strong>Reasons:</strong> ${reasons.join(', ') || 'Rate / Service Review'}</p>
              ${notes ? `<p style="margin: 4px 0;"><strong>CS Notes:</strong> ${notes}</p>` : ''}
              ${sourceEnquiryId ? `<p style="margin: 4px 0;"><strong>Origin:</strong> Accounts Enquiry → CS → AM</p>` : ''}
            </div>
            <p>
              <a href="${workspaceUrl}" style="display: inline-block; background: #095c7b; color: #ffffff; padding: 10px 18px; border-radius: 6px; text-decoration: none; font-weight: 600;">
                Open AM Escalation Workspace
              </a>
            </p>
          </div>
        `,
        skipTracking: true,
      });
    } catch (emailErr) {
      console.warn('[POST /api/cs-requests/escalate-am] Notification email failed:', emailErr);
    }

    return NextResponse.json({
      success: true,
      amEscalation,
      linkedEnquiriesUpdated: linkedEnquiries.length,
    });
  } catch (error: any) {
    console.error('[POST /api/cs-requests/escalate-am] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to escalate to AM' },
      { status: 500 }
    );
  }
}
