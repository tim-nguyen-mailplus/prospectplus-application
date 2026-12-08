import { NextRequest, NextResponse } from 'next/server';
import { requireUser } from '@/lib/api-auth';
import {
  addCsRequestNote,
  logCsRequestCustomerCall,
  sendCsRequestCustomerEmail,
} from '@/lib/cs-request-comms-server';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireUser(req);
  if (errorResponse) return errorResponse;
  if (!user) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const action = body?.action;
    const csRequestId = String(body?.csRequestId || '').trim();
    if (!csRequestId) {
      return NextResponse.json(
        { success: false, error: 'csRequestId is required' },
        { status: 400 }
      );
    }

    const actorName =
      body?.actorName ||
      user.userProfile?.displayName ||
      user.userProfile?.name ||
      user.email ||
      'Customer Success';
    const actorEmail = body?.actorEmail || user.email || '';

    if (action === 'send_email') {
      const to = Array.isArray(body?.to)
        ? body.to
        : typeof body?.to === 'string'
          ? body.to.split(',')
          : [];
      const cc = Array.isArray(body?.cc)
        ? body.cc
        : typeof body?.cc === 'string'
          ? body.cc.split(',')
          : [];

      const res = await sendCsRequestCustomerEmail({
        csRequestId,
        leadId: body?.leadId ? String(body.leadId) : undefined,
        sourceEnquiryId: body?.sourceEnquiryId ? String(body.sourceEnquiryId) : undefined,
        to,
        cc,
        subject: String(body?.subject || ''),
        html: String(body?.html || ''),
        templateId: body?.templateId ? String(body.templateId) : undefined,
        templateName: body?.templateName ? String(body.templateName) : undefined,
        campaignName: body?.campaignName ? String(body.campaignName) : undefined,
        attachments: Array.isArray(body?.attachments) ? body.attachments : undefined,
        actorName,
        actorEmail,
      });
      return NextResponse.json({ success: true, ...res });
    }

    if (action === 'log_call') {
      const res = await logCsRequestCustomerCall({
        csRequestId,
        leadId: body?.leadId ? String(body.leadId) : undefined,
        sourceEnquiryId: body?.sourceEnquiryId ? String(body.sourceEnquiryId) : undefined,
        phoneNumber: String(body?.phoneNumber || ''),
        outcome: String(body?.outcome || ''),
        notes: body?.notes ? String(body.notes) : undefined,
        telephonyProvider: body?.telephonyProvider ? String(body.telephonyProvider) : undefined,
        actorName,
        actorEmail,
      });
      return NextResponse.json({ success: true, ...res });
    }

    if (action === 'add_note') {
      const res = await addCsRequestNote({
        csRequestId,
        leadId: body?.leadId ? String(body.leadId) : undefined,
        sourceEnquiryId: body?.sourceEnquiryId ? String(body.sourceEnquiryId) : undefined,
        category: body?.category ? String(body.category) : undefined,
        note: String(body?.note || ''),
        actorName,
        actorEmail,
      });
      return NextResponse.json({ success: true, ...res });
    }

    return NextResponse.json(
      { success: false, error: 'action must be send_email, log_call, or add_note' },
      { status: 400 }
    );
  } catch (err: any) {
    console.error('[POST /api/cs-requests/communicate] Error:', err);
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to process communication' },
      { status: 400 }
    );
  }
}
