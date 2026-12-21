import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { normalizeToE164AU } from '@/lib/phone-utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const VALID_COLLECTIONS = new Set([
  'leads',
  'companies',
  'franchisees',
  'operators',
  'cs_requests',
  'accounts_enquiries',
  'tickets',
]);

/**
 * Records a click-to-dial call intent before launching the standalone 8x8 Work Desktop App
 * via `callto://`. The CDR polling worker correlates this intent using the agent's
 * 8x8 extension, normalized E.164 customer phone, and a +/-90s timestamp window.
 */
export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const crmRecordId = typeof body.crmRecordId === 'string' ? body.crmRecordId.trim() : '';
    const entityCollectionRaw = typeof body.entityCollection === 'string' ? body.entityCollection.trim() : '';
    const hasValidCollection = VALID_COLLECTIONS.has(entityCollectionRaw);
    const entityCollection = hasValidCollection ? entityCollectionRaw : 'leads';
    const rawPhone = typeof body.customerPhone === 'string' ? body.customerPhone.trim() : '';
    const customerPhone = normalizeToE164AU(rawPhone);
    const sourceLabel = typeof body.sourceLabel === 'string' ? body.sourceLabel.trim() : '';
    const csRequestId = typeof body.csRequestId === 'string' ? body.csRequestId.trim() : '';
    const enquiryId = typeof body.enquiryId === 'string' ? body.enquiryId.trim() : '';
    const ticketId = typeof body.ticketId === 'string' ? body.ticketId.trim() : '';
    const linkedCompanyIdInput = typeof body.linkedCompanyId === 'string' ? body.linkedCompanyId.trim() : '';
    const contactName = typeof body.contactName === 'string' ? body.contactName.trim() : '';
    const contactType = typeof body.contactType === 'string' ? body.contactType.trim() : '';
    const callTargetType = typeof body.callTargetType === 'string' ? body.callTargetType.trim() : '';
    const franchiseeId = typeof body.franchiseeId === 'string' ? body.franchiseeId.trim() : '';
    const franchiseeName = typeof body.franchiseeName === 'string' ? body.franchiseeName.trim() : '';
    const viaMobile = Boolean(body.viaMobile);
    const appSurfaceLabel = viaMobile ? '8x8 Work Mobile App' : '8x8 Work Desktop App';

    if (!customerPhone) {
      return NextResponse.json(
        { success: false, error: 'A valid customerPhone is required.' },
        { status: 400 }
      );
    }

    const userSnap = await db.collection('users').doc(user.uid).get();
    const userData = userSnap.exists ? userSnap.data() || {} : {};
    const agentExtension = String(userData.eightByEightExtension || '').trim();
    const author =
      String(userData.displayName || '').trim() ||
      [userData.firstName, userData.lastName].filter(Boolean).join(' ').trim() ||
      user.email ||
      'System';

    const clickedAt = new Date().toISOString();

    let resolvedCompanyId = linkedCompanyIdInput;
    let ticketNumber = '';
    if (ticketId && (!resolvedCompanyId || !sourceLabel)) {
      const ticketSnap = await db.collection('tickets').doc(ticketId).get();
      if (ticketSnap.exists) {
        const ticketData = ticketSnap.data() || {};
        if (!resolvedCompanyId) {
          resolvedCompanyId = String(ticketData.companyId || ticketData.leadId || '').trim();
        }
        ticketNumber = String(ticketData.ticketNumber || '').trim();
      }
    }

    const targetLabel =
      callTargetType === 'franchisee' && franchiseeName
        ? `Franchisee ${franchiseeName} (${customerPhone})`
        : contactName
          ? `${contactName} (${customerPhone})`
          : customerPhone;

    const effectiveSourceLabel = sourceLabel || (ticketNumber ? `Ticket #${ticketNumber}` : ticketId ? `Ticket ${ticketId}` : '');
    const baseNotes = effectiveSourceLabel
      ? `Initiated call to ${targetLabel} via ${appSurfaceLabel} (${effectiveSourceLabel}).`
      : `Initiated call to ${targetLabel} via ${appSurfaceLabel}.`;

    const baseActivityPayload = {
      type: 'Call' as const,
      date: clickedAt,
      clickedAt,
      direction: 'outbound' as const,
      phoneNumber: customerPhone,
      agentExtension: agentExtension || null,
      notes: baseNotes,
      author,
      ...(user.email ? { email: user.email } : {}),
      telephonyProvider: '8x8',
      telephonyStatus: 'intent_logged',
      ...(csRequestId ? { csRequestId } : {}),
      ...(enquiryId ? { enquiryId } : {}),
      ...(ticketId ? { ticketId } : {}),
      ...(contactName ? { contactName } : {}),
      ...(contactType ? { contactType } : {}),
      ...(callTargetType ? { callTargetType } : {}),
      ...(franchiseeId ? { franchiseeId } : {}),
      ...(franchiseeName ? { franchiseeName } : {}),
      ...(resolvedCompanyId ? { relatedCompanyId: resolvedCompanyId } : {}),
    };

    let activityDocPath: string | null = null;
    const secondaryActivityDocPaths: string[] = [];

    if (crmRecordId && hasValidCollection) {
      const activityRef = await db
        .collection(entityCollection)
        .doc(crmRecordId)
        .collection('activity')
        .add({
          ...baseActivityPayload,
          crmRecordId,
          entityCollection,
        });
      activityDocPath = activityRef.path;
    }

    // Ensure linked company record also receives the call log when calling from a ticket
    // (or when the primary target was a franchisee/operator/etc.)
    if (
      resolvedCompanyId &&
      (!activityDocPath || !((entityCollection === 'companies' || entityCollection === 'leads') && crmRecordId === resolvedCompanyId))
    ) {
      const compSnap = await db.collection('companies').doc(resolvedCompanyId).get();
      const targetCompanyCollection = compSnap.exists ? 'companies' : 'leads';
      const companyActivityRef = await db
        .collection(targetCompanyCollection)
        .doc(resolvedCompanyId)
        .collection('activity')
        .add({
          ...baseActivityPayload,
          crmRecordId: resolvedCompanyId,
          entityCollection: targetCompanyCollection,
        });
      if (!activityDocPath) {
        activityDocPath = companyActivityRef.path;
      } else {
        secondaryActivityDocPaths.push(companyActivityRef.path);
      }
    }

    // Store call log at the ticket level when initiated from a ticket
    let ticketCallLogPath: string | null = null;
    if (ticketId) {
      const ticketCallRef = await db
        .collection('tickets')
        .doc(ticketId)
        .collection('callLogs')
        .add({
          ...baseActivityPayload,
          crmRecordId: crmRecordId || resolvedCompanyId || null,
          entityCollection: crmRecordId && hasValidCollection ? entityCollection : resolvedCompanyId ? 'companies' : null,
          linkedCompanyId: resolvedCompanyId || null,
        });
      ticketCallLogPath = ticketCallRef.path;
      secondaryActivityDocPaths.push(ticketCallLogPath);
    }

    const intentRef = await db.collection('call_intents').add({
      crmRecordId: crmRecordId || resolvedCompanyId || null,
      entityCollection: crmRecordId && hasValidCollection ? entityCollection : resolvedCompanyId ? 'companies' : null,
      activityDocPath,
      ...(secondaryActivityDocPaths.length > 0 ? { secondaryActivityDocPaths } : {}),
      ...(ticketCallLogPath ? { ticketCallLogPath } : {}),
      ...(resolvedCompanyId ? { linkedCompanyId: resolvedCompanyId } : {}),
      agentUid: user.uid,
      agentEmail: user.email || null,
      agentName: author,
      agentExtension: agentExtension || null,
      direction: 'outbound',
      customerPhone,
      clickedAt,
      viaMobile,
      eightByEightCallId: null,
      durationSeconds: null,
      recordingUrl: null,
      transcriptText: null,
      status: 'intent_logged',
      ...(csRequestId ? { csRequestId } : {}),
      ...(enquiryId ? { enquiryId } : {}),
      ...(ticketId ? { ticketId } : {}),
      ...(contactName ? { contactName } : {}),
      ...(contactType ? { contactType } : {}),
      ...(callTargetType ? { callTargetType } : {}),
      ...(franchiseeId ? { franchiseeId } : {}),
      ...(franchiseeName ? { franchiseeName } : {}),
    });

    return NextResponse.json(
      {
        status: 'intent_recorded',
        intentId: intentRef.id,
        activityDocPath,
        secondaryActivityDocPaths,
        ticketCallLogPath,
        customerPhone,
        agentExtension: agentExtension || null,
      },
      { status: 201 }
    );
  } catch (error: any) {
    console.error('[Calls Intent API] Error recording call intent:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to record call intent' },
      { status: 500 }
    );
  }
}
