import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { decryptLeadId } from '@/lib/localmile-security';

const db = getFirestore(adminApp);

async function recordTermsAcceptance(rawIdOrToken: string, email?: string | null) {
  let targetId = rawIdOrToken.trim();
  const decrypted = decryptLeadId(targetId);
  if (decrypted) {
    targetId = decrypted;
  }

  const leadRef = db.collection('leads').doc(targetId);
  const compRef = db.collection('companies').doc(targetId);

  const [leadSnap, compSnap] = await Promise.all([leadRef.get(), compRef.get()]);

  if (!leadSnap.exists && !compSnap.exists) {
    return { success: false, message: 'Lead or company record not found.', status: 404 };
  }

  const primarySnap = compSnap.exists ? compSnap : leadSnap;
  const existingData = primarySnap.data() || {};

  // Preserve original acceptance timestamp if already accepted, or record current date & time
  const existingAcceptedAt =
    existingData.tncAcceptedAt ||
    existingData.emailTermsAcceptedAt ||
    existingData.termsAcceptedAt ||
    existingData.scfAcceptedAt ||
    null;

  const nowStr = existingAcceptedAt || new Date().toISOString();
  const isNewAcceptance = !existingAcceptedAt;

  const acceptedEmail =
    (email && email.trim()) ||
    existingData.tncAcceptedByEmail ||
    existingData.tncSentTo ||
    existingData.customerServiceEmail ||
    existingData.customerEmail ||
    null;

  const baseUpdates: Record<string, any> = {
    tncAcceptedAt: nowStr,
    termsAcceptedAt: nowStr,
    emailTermsAcceptedAt: nowStr,
    scfAcceptedAt: existingData.scfAcceptedAt || nowStr,
    updatedAt: new Date().toISOString(),
  };

  if (acceptedEmail) {
    baseUpdates.tncAcceptedByEmail = acceptedEmail;
  }

  const formattedDateStr = new Date(nowStr).toLocaleString('en-AU', {
    timeZone: 'Australia/Sydney',
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  if (leadSnap.exists) {
    const leadData = leadSnap.data() || {};
    const currentStatus = leadData.status || leadData.customerStatus || '';
    const isAlreadySigned = ['Signed', 'Customer', 'Won', 'Signed Customer'].includes(currentStatus);

    const leadUpdates: Record<string, any> = { ...baseUpdates };
    if (!isAlreadySigned && !compSnap.exists) {
      leadUpdates.status = 'Quote Accepted';
      leadUpdates.customerStatus = 'Quote Accepted';
    }

    await leadRef.update(leadUpdates);

    if (isNewAcceptance) {
      await leadRef.collection('activity').add({
        type: 'StatusChange',
        date: nowStr,
        notes: `Terms & Conditions (T&C's) accepted online by customer${acceptedEmail ? ` (${acceptedEmail})` : ''} via email link on ${formattedDateStr}.`,
        author: 'Customer (Online Acceptance)',
      });
    }
  }

  if (compSnap.exists) {
    const compUpdates: Record<string, any> = { ...baseUpdates };
    await compRef.update(compUpdates);

    if (isNewAcceptance) {
      await compRef.collection('activity').add({
        type: 'StatusChange',
        date: nowStr,
        notes: `Terms & Conditions (T&C's) accepted online by customer${acceptedEmail ? ` (${acceptedEmail})` : ''} via email link on ${formattedDateStr}.`,
        author: 'Customer (Online Acceptance)',
      });
    }
  }

  return {
    success: true,
    leadId: targetId,
    companyName: existingData.companyName || 'Customer',
    acceptedAt: nowStr,
    acceptedByEmail: acceptedEmail,
    alreadyAccepted: !isNewAcceptance,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { token, leadId, email } = body || {};
    const target = token || leadId;

    if (!target) {
      return NextResponse.json(
        { success: false, message: 'Missing token or leadId.' },
        { status: 400 }
      );
    }

    const result = await recordTermsAcceptance(String(target), email);
    if (!result.success) {
      return NextResponse.json(
        { success: false, message: result.message },
        { status: result.status || 400 }
      );
    }

    return NextResponse.json(result);
  } catch (error: any) {
    console.error('[Accept T&C API] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to accept Terms & Conditions.' },
      { status: 500 }
    );
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const token = searchParams.get('token') || searchParams.get('id');
  const email = searchParams.get('email');

  if (!token) {
    return NextResponse.json({ success: false, message: 'Missing token.' }, { status: 400 });
  }

  const redirectUrl = new URL(`/accept-terms/${encodeURIComponent(token)}`, request.url);
  redirectUrl.searchParams.set('accept', 'true');
  if (email) {
    redirectUrl.searchParams.set('email', email);
  }
  return NextResponse.redirect(redirectUrl);
}

