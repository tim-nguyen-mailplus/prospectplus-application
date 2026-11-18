import { NextRequest, NextResponse } from 'next/server';
import { adminDb } from '@/services/firebase-server';
import {
  acceptEnquiryOffer,
  escalateEnquiryToSarah,
} from '@/lib/accounts-enquiry-server';
import { AccountsEnquiry } from '@/lib/accounts-enquiry-types';

export const dynamic = 'force-dynamic';

async function findEnquiryByToken(token: string): Promise<AccountsEnquiry | null> {
  const snap = await adminDb
    .collection('accounts_enquiries')
    .where('offerResponseToken', '==', token)
    .limit(1)
    .get();
  if (snap.empty) return null;
  const doc = snap.docs[0];
  return { id: doc.id, ...(doc.data() as Omit<AccountsEnquiry, 'id'>) };
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const enquiry = await findEnquiryByToken(token);
    if (!enquiry) {
      return NextResponse.json(
        { success: false, error: 'Offer link not found or expired' },
        { status: 404 }
      );
    }

    return NextResponse.json({
      success: true,
      offer: {
        companyName: enquiry.companyName,
        contactName: enquiry.contactName,
        currentFuelSurchargeRate: enquiry.currentFuelSurchargeRate,
        offeredFuelSurchargeRate: enquiry.offeredFuelSurchargeRate,
        status: enquiry.status,
        offerDecision: enquiry.offerDecision || null,
        offerRespondedAt: enquiry.offerRespondedAt || null,
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to load offer' },
      { status: 500 }
    );
  }
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ token: string }> }
) {
  try {
    const { token } = await context.params;
    const body = await req.json().catch(() => ({}));
    const decision = body?.decision as 'accept' | 'decline' | undefined;

    if (decision !== 'accept' && decision !== 'decline') {
      return NextResponse.json(
        { success: false, error: 'decision must be "accept" or "decline"' },
        { status: 400 }
      );
    }

    const enquiry = await findEnquiryByToken(token);
    if (!enquiry) {
      return NextResponse.json(
        { success: false, error: 'Offer link not found or expired' },
        { status: 404 }
      );
    }

    if (enquiry.offerDecision) {
      return NextResponse.json({
        success: true,
        alreadyResponded: true,
        decision: enquiry.offerDecision,
        respondedAt: enquiry.offerRespondedAt,
      });
    }

    const nowIso = new Date().toISOString();
    const actor = enquiry.contactName
      ? `${enquiry.contactName} (Customer Email Button)`
      : 'Customer (Email Action Button)';

    // Store decision & timestamp at customer level (`companies` & `leads`)
    if (enquiry.leadId) {
      const customerResponseFields = {
        fuelSurchargeOfferDecision: decision === 'accept' ? 'accepted' : 'declined',
        fuelSurchargeOfferRespondedAt: nowIso,
      };
      const compRef = adminDb.collection('companies').doc(enquiry.leadId);
      const leadRef = adminDb.collection('leads').doc(enquiry.leadId);
      const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);
      await Promise.all([
        compSnap.exists ? compRef.update(customerResponseFields) : Promise.resolve(),
        leadSnap.exists ? leadRef.update(customerResponseFields) : Promise.resolve(),
      ]);
    }

    if (decision === 'accept') {
      await acceptEnquiryOffer(enquiry.id, {
        actor,
        method: 'email_yes',
        notes: `Customer accepted ${enquiry.offeredFuelSurchargeRate}% rate via email action button at ${nowIso}`,
        offeredRate: enquiry.offeredFuelSurchargeRate,
      });
      await adminDb.collection('accounts_enquiries').doc(enquiry.id).update({
        offerDecision: 'accepted',
        offerRespondedAt: nowIso,
      });
    } else {
      await adminDb.collection('accounts_enquiries').doc(enquiry.id).update({
        offerDecision: 'declined',
        offerRespondedAt: nowIso,
        offerDeclinedAt: nowIso,
      });
      await escalateEnquiryToSarah(enquiry.id, {
        actor,
        notes: `Customer declined ${enquiry.offeredFuelSurchargeRate}% offer via email action button at ${nowIso}`,
      });
    }

    return NextResponse.json({
      success: true,
      alreadyResponded: false,
      decision: decision === 'accept' ? 'accepted' : 'declined',
      respondedAt: nowIso,
    });
  } catch (error: any) {
    console.error('[POST /api/public/surcharge-offer/[token]] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to record response' },
      { status: 500 }
    );
  }
}
