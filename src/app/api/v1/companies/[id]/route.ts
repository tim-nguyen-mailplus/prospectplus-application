import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { findLeadByIdOrInternalId } from '@/lib/lead-lookup';
import { generateSearchKeywords } from '@/lib/search/search-utils';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.id;

    if (!rawId) {
      return NextResponse.json({ success: false, message: 'Missing company ID.' }, { status: 400 });
    }

    const lookup = await findLeadByIdOrInternalId(rawId);
    if (!lookup) {
      return NextResponse.json({ success: false, message: 'Company or Lead not found.' }, { status: 404 });
    }

    const { lead, leadId, collectionName } = lookup;

    // Fetch contacts subcollection
    const contactsSnap = await db.collection(collectionName).doc(leadId).collection('contacts').get().catch(() => null);
    const contacts = contactsSnap ? contactsSnap.docs.map(d => ({ id: d.id, ...d.data() })) : (lead.contacts || []);

    // Fetch addresses subcollection
    const addressesSnap = await db.collection(collectionName).doc(leadId).collection('addresses').get().catch(() => null);
    const additionalAddresses = addressesSnap ? addressesSnap.docs.map(d => ({ id: d.id, ...d.data() })) : [];

    return NextResponse.json({
      success: true,
      id: leadId,
      collection: collectionName,
      company: {
        ...lead,
        id: leadId,
        contacts,
        additionalAddresses
      }
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id] GET] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

async function handleUpdate(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const resolvedParams = await params;
    const rawId = resolvedParams.id;

    if (!rawId) {
      return NextResponse.json({ success: false, message: 'Missing company ID.' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const lookup = await findLeadByIdOrInternalId(rawId);
    if (!lookup) {
      return NextResponse.json({ success: false, message: `Company or Lead "${rawId}" not found.` }, { status: 404 });
    }

    const { lead, leadId, collectionName } = lookup;
    const docRef = db.collection(collectionName).doc(leadId);

    const updatePayload: Record<string, any> = {
      ...body,
      updatedAt: FieldValue.serverTimestamp()
    };

    // Protect system / immutable fields
    delete updatePayload.id;
    delete updatePayload.createdAt;
    delete updatePayload.collection;
    delete updatePayload.contacts;
    delete updatePayload.invoices;

    // Handle primary site address nesting
    if (body.address && typeof body.address === 'object') {
      if (body.address.street) updatePayload.street = body.address.street;
      if (body.address.city) updatePayload.city = body.address.city;
      if (body.address.state) updatePayload.state = body.address.state;
      if (body.address.zip) updatePayload.zip = body.address.zip;
      if (body.address.lat !== undefined) updatePayload.latitude = body.address.lat;
      if (body.address.lng !== undefined) updatePayload.longitude = body.address.lng;
    }

    // Refresh search keywords
    updatePayload.searchKeywords = generateSearchKeywords({
      ...lead,
      ...updatePayload,
      id: leadId
    });

    await docRef.update(updatePayload);

    // Activity log entry
    await docRef.collection('activity').add({
      type: 'Update',
      date: new Date().toISOString(),
      notes: `Company details updated via External API.${body.status ? ` Status: ${body.status}.` : ''}`,
      author: 'External API'
    });

    return NextResponse.json({
      success: true,
      id: leadId,
      collection: collectionName,
      message: 'Company updated successfully.'
    });

  } catch (error: any) {
    console.error('[API /api/v1/companies/[id] UPDATE] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(req, context);
}

export async function PUT(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  return handleUpdate(req, context);
}
