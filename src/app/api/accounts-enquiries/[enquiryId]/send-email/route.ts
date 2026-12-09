import { NextRequest, NextResponse } from 'next/server';
import { sendEnquiryTemplateEmail } from '@/lib/accounts-enquiry-server';
import { requireUser } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const { enquiryId } = await context.params;
    const body = await req.json();
    if (!body?.template || !body?.to) {
      return NextResponse.json(
        { success: false, error: 'template and to are required' },
        { status: 400 }
      );
    }

    const enquiry = await sendEnquiryTemplateEmail(enquiryId, {
      template: body.template,
      marketingTemplateId: body.marketingTemplateId,
      to: body.to,
      cc: body.cc,
      subject: body.subject,
      customMessage: body.customMessage,
      offeredRate:
        body.offeredRate !== undefined ? Number(body.offeredRate) : undefined,
      acceptButtonLabel: body.acceptButtonLabel,
      declineButtonLabel: body.declineButtonLabel,
      attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
      actor: body.actor || 'accounts@mailplus.com.au',
      fromEmail: body.fromEmail,
    });

    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/send-email] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to send email' },
      { status: 400 }
    );
  }
}
