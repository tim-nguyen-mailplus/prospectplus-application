import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { validateExternalApiKey } from '@/lib/external-api-auth';
import { generateRandomAlphanumeric } from '@/lib/prospect-plus-id';
import { guardAgainstAccountManagerOverwrite } from '@/lib/netsuite-status-guard';
import { generateSearchKeywords } from '@/lib/search/search-utils';
import { changeMailPlusCustomerCompanyNameOnServer } from '@/services/mailplus-customer-deactivation-server';
import { logExternalApiRequest } from '@/lib/external-api-logger';
import type { ServiceSelection } from '@/lib/types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

function normalizeService(s: any): ServiceSelection {
  if (!s || typeof s !== 'object' || !s.name || typeof s.name !== 'string') {
    throw new Error('Each service item must be an object with a valid "name" property.');
  }

  let frequency: any = s.frequency;
  if (typeof frequency === 'string') {
    const lower = frequency.trim().toLowerCase();
    if (['adhoc', 'ad-hoc', 'ad hoc'].includes(lower)) {
      frequency = 'Adhoc';
    } else if (/fortnight|bi-?weekly/i.test(lower)) {
      frequency = frequency.trim();
    } else {
      frequency = [frequency];
    }
  } else if (Array.isArray(frequency)) {
    if (frequency.length === 1 && typeof frequency[0] === 'string' && ['adhoc', 'ad-hoc', 'ad hoc'].includes(frequency[0].trim().toLowerCase())) {
      frequency = 'Adhoc';
    }
  } else {
    frequency = [];
  }

  const normalized: ServiceSelection = {
    name: s.name.trim(),
    frequency: frequency,
  };

  if (s.id !== undefined) normalized.id = String(s.id);
  if (s.rate !== undefined && !isNaN(Number(s.rate))) normalized.rate = Number(s.rate);
  if (s.rateType === 'monthly' || s.rateType === 'per_service') normalized.rateType = s.rateType;
  if (s.quantity !== undefined && !isNaN(Number(s.quantity))) normalized.quantity = Number(s.quantity);
  if (s.startDate !== undefined) normalized.startDate = String(s.startDate);
  if (s.trialStartDate !== undefined) normalized.trialStartDate = String(s.trialStartDate);
  if (s.trialEndDate !== undefined) normalized.trialEndDate = String(s.trialEndDate);
  if (s.description !== undefined && s.description !== null) normalized.description = String(s.description).trim();
  if (s.details !== undefined && s.details !== null) normalized.details = String(s.details).trim();
  if (normalized.description && !normalized.details) normalized.details = normalized.description;
  if (normalized.details && !normalized.description) normalized.description = normalized.details;

  return normalized;
}

async function generateUniqueProspectPlusId(): Promise<string> {
  let unique = false;
  let candidate = '';
  let attempts = 0;
  while (!unique && attempts < 20) {
    attempts++;
    candidate = `MP${generateRandomAlphanumeric(6)}`;
    const compSnap = await db.collection('companies').where('prospectPlusId', '==', candidate).limit(1).get();
    if (!compSnap.empty) continue;
    const leadsSnap = await db.collection('leads').where('prospectPlusId', '==', candidate).limit(1).get();
    if (!leadsSnap.empty) continue;
    unique = true;
  }
  return candidate;
}

export async function GET(req: NextRequest) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search')?.trim().toLowerCase();
    const franchiseeId = searchParams.get('franchisee_id') || searchParams.get('franchiseeId');
    const state = searchParams.get('state')?.trim().toUpperCase();
    const limitNum = Math.min(Math.max(parseInt(searchParams.get('limit') || '50', 10), 1), 200);

    let query: FirebaseFirestore.Query = db.collection('companies');

    if (franchiseeId) {
      query = query.where('franchisee_id', '==', String(franchiseeId));
    }
    if (state) {
      query = query.where('state', '==', state);
    }

    const snapshot = await query.limit(limitNum).get();
    let companies = snapshot.docs.map(doc => ({
      id: doc.id,
      ...doc.data()
    })) as any[];

    if (search) {
      companies = companies.filter(c => {
        const text = `${c.companyName || ''} ${c.internalid || ''} ${c.prospectPlusId || ''} ${c.entityId || ''} ${c.customerPhone || ''} ${c.customerEmail || ''}`.toLowerCase();
        return text.includes(search);
      });
    }

    return NextResponse.json({
      success: true,
      count: companies.length,
      companies
    });
  } catch (error: any) {
    console.error('[API /api/v1/companies GET] error:', error);
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  const isAuthorized = await validateExternalApiKey(req);
  if (!isAuthorized) {
    return NextResponse.json({ success: false, message: 'Unauthorized. Valid API key required.' }, { status: 401 });
  }

  let body: any = null;
  try {
    body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json({ success: false, message: 'Invalid or empty JSON body payload.' }, { status: 400 });
    }

    const companyName = (body.companyName || body.name || '').trim();
    if (!companyName) {
      await logExternalApiRequest({
        req,
        route: '/api/v1/companies',
        body,
        statusCode: 400,
        outcome: 'companyName is required.',
      });
      return NextResponse.json({ success: false, message: 'companyName is required.' }, { status: 400 });
    }

    const rawInternalId = body.internalid ?? body.internalId ?? body.netsuiteId;
    const internalid = rawInternalId !== undefined ? String(rawInternalId).trim() : undefined;
    const entityId = (body.entityId || body.customerEntityId || '').trim();

    // Strict lookup by document ID only
    const targetDocId = body.id || internalid;
    let existingDoc: FirebaseFirestore.DocumentSnapshot | null = null;

    if (targetDocId) {
      existingDoc = await db.collection('companies').doc(targetDocId).get();
    }

    if (existingDoc && existingDoc.exists && body.allowUpsert !== true) {
      await logExternalApiRequest({
        req,
        route: '/api/v1/companies',
        companyId: targetDocId,
        body,
        statusCode: 409,
        outcome: `Company "${targetDocId}" already exists (allowUpsert !== true).`,
      });
      return NextResponse.json({
        success: false,
        message: `Company with ID or internalid "${targetDocId}" already exists. Set "allowUpsert": true or call PATCH to update.`,
        existingId: targetDocId
      }, { status: 409 });
    }

    const prospectPlusId = body.prospectPlusId || existingDoc?.data()?.prospectPlusId || await generateUniqueProspectPlusId();

    const companyPayload: Record<string, any> = {
      ...body,
      companyName,
      status: body.status || body.customerStatus || 'Customer',
      customerStatus: body.customerStatus || body.status || 'Customer',
      prospectPlusId,
      isCompany: true,
      updatedAt: FieldValue.serverTimestamp()
    };

    delete companyPayload.allowUpsert;
    delete companyPayload.contacts;
    delete companyPayload.services;

    if (!existingDoc || !existingDoc.exists) {
      companyPayload.createdAt = FieldValue.serverTimestamp();
    }

    if (internalid) {
      companyPayload.internalid = internalid;
      companyPayload.internalId = internalid;
      companyPayload.netsuiteId = internalid;
    }
    if (entityId) {
      companyPayload.entityId = entityId;
      companyPayload.customerEntityId = entityId;
    }

    // Contact info
    if (body.customerPhone !== undefined) companyPayload.customerPhone = body.customerPhone;
    if (body.accountsPhone !== undefined) companyPayload.accountsPhone = body.accountsPhone;
    if (body.customerServiceEmail !== undefined) companyPayload.customerServiceEmail = body.customerServiceEmail;
    if (body.customerEmail !== undefined) companyPayload.customerEmail = body.customerEmail;
    if (body.websiteUrl !== undefined) companyPayload.websiteUrl = body.websiteUrl;
    if (body.abn !== undefined) companyPayload.abn = body.abn;

    // Franchisee info
    if (body.franchisee !== undefined) companyPayload.franchisee = body.franchisee;
    if (body.franchisee_id !== undefined) companyPayload.franchisee_id = String(body.franchisee_id);
    if (body.franchiseeName !== undefined) companyPayload.franchiseeName = body.franchiseeName;

    // Industry & Classification
    if (body.industryCategory !== undefined) companyPayload.industryCategory = body.industryCategory;
    if (body.industrySubCategory !== undefined) companyPayload.industrySubCategory = body.industrySubCategory;
    if (body.accountType !== undefined) companyPayload.accountType = body.accountType;
    if (body.specialCustomerType !== undefined) companyPayload.specialCustomerType = body.specialCustomerType;

    // Assignments
    if (body.salesRepAssigned !== undefined) companyPayload.salesRepAssigned = body.salesRepAssigned;
    if (body.accountManagerAssigned !== undefined) companyPayload.accountManagerAssigned = body.accountManagerAssigned;
    if (body.fieldRepAssigned !== undefined) companyPayload.fieldRepAssigned = body.fieldRepAssigned;
    if (body.customerSuccessAssigned !== undefined) companyPayload.customerSuccessAssigned = body.customerSuccessAssigned;
    if (body.debtManagementAssigned !== undefined) companyPayload.debtManagementAssigned = body.debtManagementAssigned;

    // Billing / Payment Terms
    if (body.mpexInvoicingCycle !== undefined) companyPayload.mpexInvoicingCycle = body.mpexInvoicingCycle;
    if (body.paymentTerms !== undefined) companyPayload.paymentTerms = body.paymentTerms;
    if (body.creditLimit !== undefined) companyPayload.creditLimit = Number(body.creditLimit);
    if (body.rtaDisplayName !== undefined) companyPayload.rtaDisplayName = String(body.rtaDisplayName);
    if (body.updateInvoiceDate !== undefined) companyPayload.updateInvoiceDate = Boolean(body.updateInvoiceDate);
    if (body.invoiceMethod !== undefined) companyPayload.invoiceMethod = String(body.invoiceMethod);
    if (body.invoiceConsolidationMethod !== undefined) companyPayload.invoiceConsolidationMethod = String(body.invoiceConsolidationMethod);
    if (body.invoiceByEmail !== undefined) companyPayload.invoiceByEmail = Boolean(body.invoiceByEmail);
    if (body.excludeFromBatchPrinting !== undefined) companyPayload.excludeFromBatchPrinting = Boolean(body.excludeFromBatchPrinting);
    if (body.excludeFromDebtorCampaign !== undefined) companyPayload.excludeFromDebtorCampaign = Boolean(body.excludeFromDebtorCampaign);
    if (body.consolidatedInvoices !== undefined) companyPayload.consolidatedInvoices = Boolean(body.consolidatedInvoices);
    if (body.nationalAccounts !== undefined) companyPayload.nationalAccounts = Boolean(body.nationalAccounts);
    if (body.useHosName !== undefined) companyPayload.useHosName = Boolean(body.useHosName);

    // Primary Site Address
    if (body.address && typeof body.address === 'object') {
      companyPayload.address = body.address;
      if (body.address.street) companyPayload.street = body.address.street;
      if (body.address.city) companyPayload.city = body.address.city;
      if (body.address.state) companyPayload.state = body.address.state;
      if (body.address.zip) companyPayload.zip = body.address.zip;
      if (body.address.lat !== undefined) companyPayload.latitude = body.address.lat;
      if (body.address.lng !== undefined) companyPayload.longitude = body.address.lng;
    } else {
      if (body.street !== undefined) companyPayload.street = body.street;
      if (body.city !== undefined) companyPayload.city = body.city;
      if (body.state !== undefined) companyPayload.state = body.state;
      if (body.zip !== undefined) companyPayload.zip = body.zip;
      if (body.latitude !== undefined) companyPayload.latitude = body.latitude;
      if (body.longitude !== undefined) companyPayload.longitude = body.longitude;
    }

    // Postal / Billing Address
    if (body.postalAddress && typeof body.postalAddress === 'object') {
      companyPayload.postalAddress = body.postalAddress;
    }

    if (existingDoc && existingDoc.exists) {
      const amGuardResult = guardAgainstAccountManagerOverwrite(companyPayload, existingDoc.data(), {
        force: Boolean(body.forceAccountManagerOverwrite),
      });
      if (amGuardResult.prevented) {
        console.info(
          `[API /api/v1/companies POST] Preserved existing Account Manager (${amGuardResult.preservedAccountManager}) for ${targetDocId}; stripped external fields: ${amGuardResult.strippedFields.join(', ')}`
        );
      }
    }

    // Search keywords
    companyPayload.searchKeywords = generateSearchKeywords({
      ...companyPayload,
      id: targetDocId || prospectPlusId
    });

    const docRef = targetDocId 
      ? db.collection('companies').doc(targetDocId) 
      : db.collection('companies').doc();

    const finalDocId = docRef.id;
    companyPayload.id = finalDocId;

    await docRef.set(companyPayload, { merge: true });

    // Handle initial contacts array if provided
    if (Array.isArray(body.contacts) && body.contacts.length > 0) {
      const contactsBatch = db.batch();
      body.contacts.forEach((contact: any, idx: number) => {
        const cRef = docRef.collection('contacts').doc(contact.id ? String(contact.id) : `contact-${idx + 1}`);
        contactsBatch.set(cRef, {
          name: contact.name || `${contact.firstName || ''} ${contact.lastName || ''}`.trim() || 'Contact',
          email: contact.email || '',
          phone: contact.phone || '',
          title: contact.title || '',
          isPrimary: contact.isPrimary ?? (idx === 0),
          isAccountsPayable: !!contact.isAccountsPayable,
          accessToShipMate: contact.accessToShipMate || 'no',
          accessToLocalMile: contact.accessToLocalMile || 'no',
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp()
        }, { merge: true });
      });
      await contactsBatch.commit();
      await docRef.update({ contactCount: body.contacts.length });
    }

    // Handle initial services array if provided
    if (Array.isArray(body.services) && body.services.length > 0) {
      const normalizedServices = body.services.map((s: any) => normalizeService(s));
      await docRef.update({
        services: normalizedServices,
        updatedAt: FieldValue.serverTimestamp()
      });
    }

    // Audit activity log
    await docRef.collection('activity').add({
      type: 'Create',
      date: new Date().toISOString(),
      notes: `Company created via External API.${internalid ? ` NetSuite Internal ID: ${internalid}.` : ''}`,
      author: 'External API'
    });

    if (body.rtaDisplayName !== undefined) {
      const nextRtaDisplayName = String(body.rtaDisplayName || '').trim();
      if (nextRtaDisplayName) {
        await changeMailPlusCustomerCompanyNameOnServer({
          leadId: finalDocId,
          nsId: internalid ? String(internalid) : undefined,
          companyName: nextRtaDisplayName,
        }).catch((err) => {
          console.warn(`[API /api/v1/companies POST] Failed to sync RTA Display Name to MailPlus:`, err);
        });
      }
    }

    await logExternalApiRequest({
      req,
      route: '/api/v1/companies',
      companyId: finalDocId,
      body,
      statusCode: 201,
      outcome: 'Company created successfully.',
    });

    return NextResponse.json({
      success: true,
      id: finalDocId,
      prospectPlusId,
      message: 'Company created successfully.',
      company: companyPayload
    }, { status: 201 });

  } catch (error: any) {
    console.error('[API /api/v1/companies POST] error:', error);
    await logExternalApiRequest({
      req,
      route: '/api/v1/companies',
      body,
      statusCode: 500,
      outcome: error?.message || 'Internal Server Error',
    });
    return NextResponse.json({ success: false, message: error.message || 'Internal Server Error' }, { status: 500 });
  }
}
