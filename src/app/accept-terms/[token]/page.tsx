import type { Metadata } from 'next';
import { adminDb } from '@/services/firebase-server';
import { notFound } from 'next/navigation';
import { decryptLeadId } from '@/lib/localmile-security';
import AcceptTermsClient from './accept-terms-client';

export const metadata: Metadata = {
  title: 'Accept Terms & Conditions',
};

export default async function AcceptTermsPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams?: Promise<{ accept?: string; email?: string }>;
}) {
  const { token } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const autoAccept = resolvedSearchParams.accept === 'true' || resolvedSearchParams.accept === '1';
  const emailParam = resolvedSearchParams.email || '';

  let targetId = token;
  const decrypted = decryptLeadId(token);
  if (decrypted) {
    targetId = decrypted;
  }

  let docSnap = await adminDb.collection('companies').doc(targetId).get();
  if (!docSnap.exists) {
    docSnap = await adminDb.collection('leads').doc(targetId).get();
  }

  if (!docSnap.exists) {
    const querySnap = await adminDb.collection('leads').where('id', '==', targetId).limit(1).get();
    if (!querySnap.empty) {
      docSnap = querySnap.docs[0];
    }
  }

  if (!docSnap.exists) {
    notFound();
  }

  const rawData = docSnap.data() || {};
  const leadData = JSON.parse(JSON.stringify({ id: docSnap.id, ...rawData }));

  return (
    <AcceptTermsClient
      token={token}
      lead={leadData}
      autoAccept={autoAccept}
      recipientEmail={emailParam}
    />
  );
}

