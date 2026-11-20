import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { findAllLeadsByIdOrInternalId } from '@/lib/lead-lookup';

const db = getFirestore(adminApp);
const API_KEY = process.env.PROSPECTPLUS_API_KEY;

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const apiKeyHeader = req.headers.get('x-api-key');
  const resolvedParams = await params;
  const companyId = resolvedParams.id;

  if (!API_KEY || apiKeyHeader !== API_KEY) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { type, tag, addressId, address } = body;

    if (!type || !['postal', 'additional'].includes(type)) {
      return NextResponse.json({ error: 'Invalid type. Must be "postal" or "additional"' }, { status: 400 });
    }

    if (!address || typeof address !== 'object') {
      return NextResponse.json({ error: 'Address object is required' }, { status: 400 });
    }

    const { street, city, state, zip, country, address1, lat, lng, partnerLocationId } = address;

    if (!(street || address1) || !city || !state || !zip) {
      return NextResponse.json({ error: 'street (or address1), city, state, and zip are required in the address object' }, { status: 400 });
    }

    const matches = await findAllLeadsByIdOrInternalId(companyId);

    if (matches.length === 0) {
      return NextResponse.json({ error: 'Company not found' }, { status: 404 });
    }

    const addressData: any = {
      street,
      city,
      state,
      zip,
      country: country || 'Australia',
      updatedAt: FieldValue.serverTimestamp()
    };

    if (address1 !== undefined) addressData.address1 = address1;
    if (lat !== undefined) addressData.lat = lat;
    if (lng !== undefined) addressData.lng = lng;
    if (partnerLocationId !== undefined) addressData.partnerLocationId = partnerLocationId;

    const targetRefs = matches.map((m) => db.collection(m.collectionName).doc(m.leadId));
    const updatedTargets = matches.map((m) => ({ id: m.leadId, collection: m.collectionName }));

    if (type === 'postal') {
      await Promise.all(
        targetRefs.map(async (targetRef) => {
          await targetRef.update({
            postalAddress: addressData,
            updatedAt: FieldValue.serverTimestamp()
          });

          await targetRef.collection('activity').add({
            type: 'Update',
            date: new Date().toISOString(),
            notes: 'Postal address updated via API.',
            author: 'External API'
          });
        })
      );

      return NextResponse.json({
        success: true,
        updatedTargets,
        message: 'Postal address updated successfully.'
      });
    } else {
      // type === 'additional'
      if (!tag) {
        return NextResponse.json({ error: 'tag description is required for additional addresses' }, { status: 400 });
      }

      addressData.tag = tag;

      const finalAddressId = addressId || targetRefs[0].collection('addresses').doc().id;
      let anyUpdated = false;

      await Promise.all(
        targetRefs.map(async (targetRef) => {
          let isUpdate = false;
          const subDocRef = targetRef.collection('addresses').doc(finalAddressId);
          if (addressId) {
            const subDocSnap = await subDocRef.get();
            if (subDocSnap.exists) {
              await subDocRef.update(addressData);
              isUpdate = true;
              anyUpdated = true;
            } else {
              await subDocRef.set({ ...addressData, createdAt: FieldValue.serverTimestamp() });
            }
          } else {
            await subDocRef.set({ ...addressData, createdAt: FieldValue.serverTimestamp() });
          }

          await targetRef.collection('activity').add({
            type: 'Update',
            date: new Date().toISOString(),
            notes: `Additional address (${tag}) ${isUpdate ? 'updated' : 'added'} via API.`,
            author: 'External API'
          });
        })
      );

      return NextResponse.json({
        success: true,
        addressId: finalAddressId,
        updatedTargets,
        message: `Additional address (${tag}) ${anyUpdated ? 'updated' : 'added'} successfully.`
      });
    }

  } catch (error: any) {
    console.error('Error handling company address API:', error);
    return NextResponse.json({ error: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
