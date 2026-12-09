import { NextRequest, NextResponse } from 'next/server';
import {
  getAccountsEnquiryById,
  resolveFranchiseeEmailForEnquiry,
  sendFranchiseeChaseEmail,
} from '@/lib/accounts-enquiry-server';
import { requireUser } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const { enquiryId } = await context.params;
    const enquiry = await getAccountsEnquiryById(enquiryId);
    if (!enquiry) {
      return NextResponse.json(
        { success: false, error: 'Enquiry not found' },
        { status: 404 }
      );
    }
    const resolved = await resolveFranchiseeEmailForEnquiry(enquiry);
    return NextResponse.json({
      success: true,
      franchiseeEmail: resolved.franchiseeEmail,
      franchiseeName: resolved.franchiseeName,
      franchiseeContact: resolved.franchiseeContact,
      franchiseeMobile: resolved.franchiseeMobile,
      franchiseeId: resolved.franchiseeId,
    });
  } catch (error: any) {
    console.error('[GET /api/accounts-enquiries/chase-franchisee-email] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to resolve franchisee email' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  const authResult = await requireUser(req, { disallowedRoles: ['user'] });
  if (authResult.errorResponse) return authResult.errorResponse;

  try {
    const { enquiryId } = await context.params;
    const body = await req.json();
    if (!body?.subject?.trim() || !body?.bodyText?.trim()) {
      return NextResponse.json(
        { success: false, error: 'subject and bodyText are required' },
        { status: 400 }
      );
    }

    const enquiry = await sendFranchiseeChaseEmail(enquiryId, {
      to: body.to,
      fromEmail: body.fromEmail || 'accounts@mailplus.com.au',
      subject: body.subject,
      bodyText: body.bodyText,
      templateKey: body.templateKey,
      attachments: Array.isArray(body.attachments) ? body.attachments : undefined,
      actor: body.actor || body.fromEmail || 'accounts@mailplus.com.au',
    });

    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    console.error('[POST /api/accounts-enquiries/chase-franchisee-email] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to send franchisee chase email' },
      { status: 400 }
    );
  }
}
