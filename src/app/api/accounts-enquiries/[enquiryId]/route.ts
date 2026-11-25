import { NextRequest, NextResponse } from 'next/server';
import { getAuth } from 'firebase-admin/auth';
import { adminApp } from '@/lib/firebase-admin';
import { adminDb } from '@/services/firebase-server';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { canDeleteAccountsEnquiry } from '@/lib/lead-permissions';
import {
  deleteAccountsEnquiry,
  getAccountsEnquiryById,
  updateAccountsEnquiryDetails,
  updateAccountsEnquiryStatus,
} from '@/lib/accounts-enquiry-server';

export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const enquiry = await getAccountsEnquiryById(enquiryId);
    if (!enquiry) {
      return NextResponse.json({ success: false, error: 'Enquiry not found' }, { status: 404 });
    }
    return NextResponse.json({ success: true, enquiry });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch enquiry' },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const { enquiryId } = await context.params;
    const body = await req.json();
    const actor = body.actor || 'accounts@mailplus.com.au';

    if (body?.status) {
      if (body.status === 'closed_no_change' && (!body.notes || !String(body.notes).trim())) {
        return NextResponse.json(
          {
            success: false,
            error: 'Notes are required when closing an enquiry without any change.',
          },
          { status: 400 }
        );
      }
      if (
        body.status === 'closed_credit_issued' &&
        !String(body.creditMemoNumber || '').trim() &&
        !String(body.notes || '').trim()
      ) {
        return NextResponse.json(
          {
            success: false,
            error: 'A credit memo number or resolution note is required when closing with a credit.',
          },
          { status: 400 }
        );
      }
      const enquiry = await updateAccountsEnquiryStatus(enquiryId, {
        status: body.status,
        notes: body.notes,
        actor,
        fromEmail: body.fromEmail,
        customerEmailOptions: body.customerEmailOptions,
        creditMemoNumber: body.creditMemoNumber,
        creditMemoId: body.creditMemoId,
        creditIssuedAmount:
          body.creditIssuedAmount !== undefined ? Number(body.creditIssuedAmount) : undefined,
        invoiceNumber: body.invoiceNumber,
      });
      return NextResponse.json({ success: true, enquiry });
    }

    if (
      body?.summary !== undefined ||
      body?.invoiceNumber !== undefined ||
      Array.isArray(body?.enquiryTypes) ||
      body?.note !== undefined ||
      body?.aveInvValueExFuelGst !== undefined ||
      body?.surchargeBilledEst !== undefined ||
      body?.firstCustomerContactAt !== undefined ||
      body?.firstAccountsReplyAt !== undefined ||
      body?.finalSurchargeRate !== undefined ||
      body?.otherMonthlyReduction !== undefined ||
      body?.creditIssuedAmount !== undefined ||
      body?.dateInvoicePaid !== undefined ||
      body?.emailThreadUrl !== undefined ||
      body?.ppPic !== undefined ||
      body?.nextStepComments !== undefined ||
      Array.isArray(body?.proofAttachments)
    ) {
      const enquiry = await updateAccountsEnquiryDetails(enquiryId, {
        summary: body.summary,
        invoiceNumber: body.invoiceNumber,
        enquiryTypes: body.enquiryTypes,
        note: body.note,
        aveInvValueExFuelGst:
          body.aveInvValueExFuelGst !== undefined
            ? Number(body.aveInvValueExFuelGst)
            : undefined,
        surchargeBilledEst:
          body.surchargeBilledEst !== undefined
            ? Number(body.surchargeBilledEst)
            : undefined,
        firstCustomerContactAt: body.firstCustomerContactAt,
        firstAccountsReplyAt: body.firstAccountsReplyAt,
        finalSurchargeRate:
          body.finalSurchargeRate !== undefined
            ? Number(body.finalSurchargeRate)
            : undefined,
        otherMonthlyReduction:
          body.otherMonthlyReduction !== undefined
            ? Number(body.otherMonthlyReduction)
            : undefined,
        creditIssuedAmount:
          body.creditIssuedAmount !== undefined
            ? Number(body.creditIssuedAmount)
            : undefined,
        dateInvoicePaid: body.dateInvoicePaid,
        emailThreadUrl: body.emailThreadUrl,
        ppPic: body.ppPic,
        nextStepComments: body.nextStepComments,
        proofAttachments: Array.isArray(body.proofAttachments) ? body.proofAttachments : undefined,
        actor,
      });
      return NextResponse.json({ success: true, enquiry });
    }

    return NextResponse.json(
      { success: false, error: 'status or editable fields (summary, invoiceNumber, enquiryTypes, note) are required' },
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to update enquiry' },
      { status: 500 }
    );
  }
}

export const POST = PATCH;

export async function DELETE(
  req: NextRequest,
  context: { params: Promise<{ enquiryId: string }> }
) {
  try {
    const authHeader = req.headers.get('Authorization');
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
    }

    const idToken = authHeader.slice(7);
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    const uid = decoded.uid;

    const userSnap = await adminDb.collection('users').doc(uid).get();
    const userData = userSnap.exists ? { uid, ...userSnap.data() } : { uid };

    if (!canDeleteAccountsEnquiry(userData, SUPER_ADMIN_UIDS.includes(uid))) {
      return NextResponse.json(
        {
          success: false,
          error: 'Only Admins and SuperAdmins can delete account enquiries.',
        },
        { status: 403 }
      );
    }

    const { enquiryId } = await context.params;
    await deleteAccountsEnquiry(enquiryId);
    return NextResponse.json({ success: true });
  } catch (error: any) {
    const message = error?.message || 'Failed to delete enquiry';
    const status = message === 'Enquiry not found' ? 404 : 500;
    return NextResponse.json({ success: false, error: message }, { status });
  }
}
