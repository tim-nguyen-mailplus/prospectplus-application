import type { Metadata } from 'next';
import { adminDb } from '@/services/firebase-server';
import { notFound } from 'next/navigation';
import SofClient from './sof-client';
import { decryptLeadId } from '@/lib/localmile-security';
import type { Lead } from '@/lib/types';

import { checkHasAmpo, checkHasAmStreet, checkHasPostalAddress, checkHasStreetAddress, isLpoEntity } from '@/lib/standing-order';

export const metadata: Metadata = {
  title: 'Service Order Form',
};

export default async function SofPage({ 
  params,
  searchParams
}: { 
  params: Promise<{ id: string }>;
  searchParams?: Promise<{ fromScf?: string }>;
}) {
  const { id } = await params;
  const resolvedSearchParams = searchParams ? await searchParams : {};
  const fromScf = resolvedSearchParams.fromScf || '';

  let targetId = id;
  const decrypted = decryptLeadId(id);
  if (decrypted) {
    targetId = decrypted;
  }

  // Try leads collection first
  let docSnap = await adminDb.collection('leads').doc(targetId).get();
  
  // Fallback to companies collection
  if (!docSnap.exists) {
    docSnap = await adminDb.collection('companies').doc(targetId).get();
  }

  // If still not found, search by collectionGroup / query id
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
  const leadData = JSON.parse(JSON.stringify({ id: docSnap.id, ...rawData })) as Lead;
  const isLpo = isLpoEntity(leadData);

  // 1. Check if direct lead services or staged scheduledServiceChange contains AMPO
  let hasAmpo = !isLpo && checkHasAmpo(leadData);
  let scfData: any = null;

  // 2. If fromScf is provided, fetch that specific SCF document
  if (fromScf && !isLpo) {
    try {
      const directScfSnap = await docSnap.ref.collection('scfs').doc(fromScf).get();
      if (directScfSnap.exists) {
        scfData = directScfSnap.data();
      } else {
        const altCol = docSnap.ref.parent.id === 'companies' ? 'leads' : 'companies';
        const altScfSnap = await adminDb.collection(altCol).doc(docSnap.id).collection('scfs').doc(fromScf).get();
        if (altScfSnap.exists) {
          scfData = altScfSnap.data();
        } else {
          const groupSnap = await adminDb.collectionGroup('scfs').where('id', '==', fromScf).limit(1).get();
          if (!groupSnap.empty) {
            scfData = groupSnap.docs[0].data();
          }
        }
      }
      if (scfData && checkHasAmpo(scfData)) {
        hasAmpo = true;
      }
    } catch (e) {
      console.warn('[SOF Page] Failed to fetch SCF by fromScf:', e);
    }
  }

  // 3. Fallback: Query all SCFs in the lead/company's 'scfs' subcollection for any active/pending AMPO quote
  if (!hasAmpo && !isLpo) {
    try {
      const scfsSnap = await docSnap.ref.collection('scfs').get();
      for (const sDoc of scfsSnap.docs) {
        const sData = sDoc.data();
        if (sData.status !== 'Cancelled' && checkHasAmpo(sData)) {
          hasAmpo = true;
          if (!scfData) scfData = sData;
          break;
        }
      }
    } catch (e) {
      console.warn('[SOF Page] Failed to query scfs subcollection:', e);
    }
  }

  const hasPostal = checkHasPostalAddress(leadData) || (scfData && checkHasPostalAddress(scfData));
  const hasAmStreet = !isLpo && (checkHasAmStreet(leadData) || (scfData && checkHasAmStreet(scfData)));
  const hasStreet = checkHasStreetAddress(leadData) || (scfData && checkHasStreetAddress(scfData));
  const hasAddress = hasPostal || (hasAmStreet && hasStreet);
  const isValidSof = hasAmpo && hasAddress;

  let invalidReason = '';
  if (!hasAmpo && !hasAddress) {
    invalidReason = 'An active AMPO or AM Street service and a registered Postal / Street address are required before a Standing Order Form can be generated or signed.';
  } else if (!hasAmpo) {
    invalidReason = 'An active AMPO or AM Street service must be selected for this lead before a Standing Order Form can be generated or signed.';
  } else if (!hasAddress) {
    invalidReason = hasAmStreet
      ? 'A registered Street / Premises or Postal / PO Box address is required before a Standing Order Form can be generated or signed.'
      : 'A registered Postal / PO Box address is required before a Standing Order Form can be generated or signed.';
  }

  const resolvedLead: Lead = {
    ...leadData,
    postalAddress: leadData.postalAddress || scfData?.postalAddress,
    services: (leadData.services && leadData.services.length > 0) 
      ? leadData.services 
      : (scfData?.services || leadData.scheduledServiceChange?.services || leadData.services)
  };

  return (
    <SofClient 
      token={id}
      lead={resolvedLead}
      isValidSof={isValidSof}
      invalidReason={invalidReason}
      fromScf={fromScf}
    />
  );
}
