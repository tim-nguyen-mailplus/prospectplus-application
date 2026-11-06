import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getLpoConnectDb } from '@/lib/lpo-connect-db';
import { sendNewLeadToNetSuite } from '@/services/netsuite';
import type { ServiceSelection } from '@/lib/types';

type ServiceDay = 'Mon' | 'Tue' | 'Wed' | 'Thu' | 'Fri';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
};

export async function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: CORS_HEADERS });
}

interface SubCustomerRequestPayload {
  lpoId: string;
  lpoName?: string;
  lpoEmail?: string;
  lpoDetails?: Record<string, any>;
  existingNumericId?: string;
  existingSalesRecordInternalId?: string;
  customer: {
    company: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    address: string;
    suburb: string;
    state: string;
    postcode: string;
    instructions?: string;
    coordinates?: { lat: number; lng: number } | null;
  };
  billing: 'lpo' | 'customer';
  jobType: 'one-off' | 'scheduled';
  service: 'site-to-lpo' | 'lpo-to-site' | 'round-trip' | string;
  serviceInternalId?: string;
  serviceRate?: string | number;
  date?: string;
  frequency?: string[];
  preferredTime?: string;
  timeConstraintType?: 'ON' | 'AFTER';
  additionalBagRate?: string | number;
}

const VALID_DAYS: ServiceDay[] = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'];
const DAY_NORMALIZATION_MAP: Record<string, ServiceDay> = {
  mon: 'Mon',
  monday: 'Mon',
  m: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  t: 'Tue',
  wed: 'Wed',
  wednesday: 'Wed',
  w: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  th: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
  f: 'Fri',
};

function normalizeFrequencyDays(
  jobType: string,
  frequency?: string[]
): ServiceDay[] | 'Adhoc' {
  if (jobType !== 'scheduled' || !Array.isArray(frequency) || frequency.length === 0) {
    return 'Adhoc';
  }
  const normalized: ServiceDay[] = [];
  for (const raw of frequency) {
    const key = String(raw || '').trim().toLowerCase();
    const mapped = DAY_NORMALIZATION_MAP[key];
    if (mapped && VALID_DAYS.includes(mapped) && !normalized.includes(mapped)) {
      normalized.push(mapped);
    }
  }
  return normalized.length > 0 ? normalized : 'Adhoc';
}

function getShorthandFrequency(frequency?: string[]): string {
  if (!Array.isArray(frequency) || frequency.length === 0) return '';
  const map: Record<string, string> = {
    Mon: 'M',
    Tue: 'T',
    Wed: 'W',
    Thu: 'Th',
    Fri: 'F',
    Monday: 'M',
    Tuesday: 'T',
    Wednesday: 'W',
    Thursday: 'Th',
    Friday: 'F',
  };
  return frequency.map((d) => map[d] || d).join(',');
}

function buildSelectedServices(
  payload: SubCustomerRequestPayload,
  lpoData: Record<string, any>
): {
  services: ServiceSelection[];
  selectedServiceCode: string;
  selectedRate: number;
  selectedServiceInternalId: string;
  monthlyValue: number;
  ampoRate: number | null;
  pmpoRate: number | null;
  packageRate: number | null;
  additionalBagRate: number | null;
} {
  const { service, serviceInternalId, serviceRate, jobType, frequency, date } = payload;

  const defaultAmpoRate = parseFloat(String(lpoData.lpoServiceAMPORate || '10')) || 10;
  const defaultPmpoRate = parseFloat(String(lpoData.lpoServicePMPORate || '10')) || 10;
  const defaultPackageRate = parseFloat(String(lpoData.lpoServiceAMPOPMPORate || '20')) || 20;
  const rawAdditionalBag =
    payload.additionalBagRate ??
    lpoData.lpoServiceAdditionalLPOBagRate ??
    lpoData.lpoServiceAdditionalBagRate ??
    null;
  const additionalBagRate =
    rawAdditionalBag !== null && rawAdditionalBag !== undefined && rawAdditionalBag !== ''
      ? parseFloat(String(rawAdditionalBag)) || null
      : null;

  let selectedServiceCode = 'PMPO';
  let fallbackCatalogId = '502';
  let resolvedInternalId = String(serviceInternalId || '').trim();
  let selectedRate = parseFloat(String(serviceRate || '')) || 0;

  if (service === 'lpo-to-site' || service === 'AMPO') {
    selectedServiceCode = 'AMPO';
    fallbackCatalogId = '501';
    if (!resolvedInternalId || resolvedInternalId === 'null') {
      resolvedInternalId = String(lpoData.lpoServiceAMPOInternalID || '501');
    }
    if (!selectedRate) selectedRate = defaultAmpoRate;
  } else if (service === 'round-trip' || service === 'Package: AMPO & PMPO') {
    selectedServiceCode = 'Package: AMPO & PMPO';
    fallbackCatalogId = '76';
    if (!resolvedInternalId || resolvedInternalId === 'null') {
      resolvedInternalId = String(lpoData.lpoServiceAMPOPMPOInternalID || '76');
    }
    if (!selectedRate) selectedRate = defaultPackageRate;
  } else {
    // Default to site-to-lpo -> PMPO
    selectedServiceCode = 'PMPO';
    fallbackCatalogId = '502';
    if (!resolvedInternalId || resolvedInternalId === 'null') {
      resolvedInternalId = String(lpoData.lpoServicePMPOInternalID || '502');
    }
    if (!selectedRate) selectedRate = defaultPmpoRate;
  }

  const normalizedFrequency = normalizeFrequencyDays(jobType, frequency);
  const startDate = date || new Date().toISOString().split('T')[0];

  const primaryServiceSelection: ServiceSelection = {
    id: resolvedInternalId || fallbackCatalogId,
    name: selectedServiceCode,
    frequency: normalizedFrequency,
    rate: selectedRate,
    startDate,
  };

  const services: ServiceSelection[] = [primaryServiceSelection];

  // Calculate monthly value using the same formula as /api/companies/[id]/services
  const weeklyVal = Array.isArray(normalizedFrequency)
    ? selectedRate * normalizedFrequency.length
    : selectedRate;
  const monthlyValue = Array.isArray(normalizedFrequency)
    ? Number((weeklyVal * 4.33).toFixed(2))
    : Number(selectedRate.toFixed(2));

  return {
    services,
    selectedServiceCode,
    selectedRate,
    selectedServiceInternalId: resolvedInternalId || fallbackCatalogId,
    monthlyValue,
    ampoRate: selectedServiceCode === 'AMPO' ? selectedRate : defaultAmpoRate,
    pmpoRate: selectedServiceCode === 'PMPO' ? selectedRate : defaultPmpoRate,
    packageRate: selectedServiceCode === 'Package: AMPO & PMPO' ? selectedRate : defaultPackageRate,
    additionalBagRate,
  };
}

async function resolveFranchiseeFromCrm(
  prospectDb: FirebaseFirestore.Firestore,
  lpoId: string,
  suburb: string,
  state: string,
  postcode: string
): Promise<{
  franchiseeId: string;
  franchiseeName: string;
  franchiseeEmail: string;
  franchiseePhone: string;
  matchedByParentLpo: boolean;
}> {
  const targetLpoId = String(lpoId || '').trim();
  const targetSuburb = String(suburb || '').trim().toUpperCase();
  const targetState = String(state || '').trim().toUpperCase();
  const targetPostcode = String(postcode || '').trim();

  const franchiseesSnap = await prospectDb.collection('franchisees').get();

  let fallbackSuburbMatch: {
    franchiseeId: string;
    franchiseeName: string;
    franchiseeEmail: string;
    franchiseePhone: string;
  } | null = null;

  for (const docSnap of franchiseesSnap.docs) {
    const data = docSnap.data() || {};
    const franchiseeId = String(data.internalId || docSnap.id || '').trim();
    const franchiseeName = String(data.name || '').trim();
    const franchiseeEmail = String(data.email || '').trim();
    const franchiseePhone = String(data.mobile || data.phone || '').trim();

    let suburbsList: any[] = [];
    if (Array.isArray(data.ausPostSuburbsJson)) {
      suburbsList = data.ausPostSuburbsJson;
    } else if (typeof data.ausPostSuburbsJson === 'string' && data.ausPostSuburbsJson.trim()) {
      try {
        const parsed = JSON.parse(data.ausPostSuburbsJson);
        if (Array.isArray(parsed)) suburbsList = parsed;
      } catch {
        // ignore malformed JSON
      }
    }

    for (const entry of suburbsList) {
      if (!entry || typeof entry !== 'object') continue;
      const entrySuburb = String(entry.suburbs ?? entry.suburb ?? '').trim().toUpperCase();
      const entryState = String(entry.state ?? '').trim().toUpperCase();
      const entryPostcode = String(entry.post_code ?? entry.postcode ?? '').trim();
      const entryParentLpoId = String(entry.parent_lpo_id ?? entry.parentLpoId ?? '').trim();

      const isAddressMatch =
        entrySuburb === targetSuburb &&
        entryState === targetState &&
        entryPostcode === targetPostcode;

      if (isAddressMatch) {
        if (entryParentLpoId === targetLpoId) {
          return {
            franchiseeId,
            franchiseeName,
            franchiseeEmail,
            franchiseePhone,
            matchedByParentLpo: true,
          };
        }
        if (!fallbackSuburbMatch) {
          fallbackSuburbMatch = {
            franchiseeId,
            franchiseeName,
            franchiseeEmail,
            franchiseePhone,
          };
        }
      }
    }
  }

  if (fallbackSuburbMatch) {
    console.warn(
      `[create-subcustomer] No ausPostSuburbsJson entry had parent_lpo_id=${targetLpoId} for ${targetSuburb} ${targetState} ${targetPostcode}. Using 3-way suburb/state/postcode match: ${fallbackSuburbMatch.franchiseeName} (${fallbackSuburbMatch.franchiseeId}).`
    );
    return {
      ...fallbackSuburbMatch,
      matchedByParentLpo: false,
    };
  }

  return {
    franchiseeId: '',
    franchiseeName: '',
    franchiseeEmail: '',
    franchiseePhone: '',
    matchedByParentLpo: false,
  };
}

export async function POST(request: NextRequest) {
  try {
    const body: SubCustomerRequestPayload = await request.json();

    if (!body || !body.lpoId || !body.customer || !body.customer.company) {
      return NextResponse.json(
        {
          success: false,
          message: 'Missing required fields: lpoId and customer details are required.',
        },
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const prospectDb = getFirestore(adminApp);
    const lpoConnectDb = getLpoConnectDb();

    const lpoId = String(body.lpoId).trim();
    const customer = body.customer;
    const billing = body.billing || 'lpo';
    const jobType = body.jobType || 'one-off';

    // Fetch parent LPO details from lpoconnect or ProspectPlus for rates & metadata
    let lpoData: Record<string, any> = { ...(body.lpoDetails || {}) };
    try {
      const lpoDocSnap = await lpoConnectDb.collection('lpo').doc(lpoId).get();
      if (lpoDocSnap.exists) {
        lpoData = { ...(lpoDocSnap.data() || {}), ...lpoData };
      }
    } catch (e) {
      console.warn(`[create-subcustomer] Could not read lpo/${lpoId} from lpoconnect:`, e);
    }

    let parentLeadData: Record<string, any> = {};
    try {
      const parentLeadSnap = await prospectDb.collection('leads').doc(lpoId).get();
      if (parentLeadSnap.exists) {
        parentLeadData = parentLeadSnap.data() || {};
      } else {
        const parentCompSnap = await prospectDb.collection('companies').doc(lpoId).get();
        if (parentCompSnap.exists) {
          parentLeadData = parentCompSnap.data() || {};
        }
      }
    } catch (e) {
      console.warn(`[create-subcustomer] Could not read parent LPO ${lpoId} from CRM:`, e);
    }

    // 1. Resolve Franchisee from mailplus-outbound-leads-crm `franchisees` collection (`ausPostSuburbsJson`)
    const franchiseeMatch = await resolveFranchiseeFromCrm(
      prospectDb,
      lpoId,
      customer.suburb,
      customer.state,
      customer.postcode
    );

    const matchedFranchiseeId = franchiseeMatch.franchiseeId;
    const matchedFranchiseeName = franchiseeMatch.franchiseeName;
    const matchedFranchiseeEmail = franchiseeMatch.franchiseeEmail;
    const matchedFranchiseePhone = franchiseeMatch.franchiseePhone;

    console.log(
      `[create-subcustomer] Resolved franchisee for LPO ${lpoId} (${customer.suburb}, ${customer.state}, ${customer.postcode}): ID="${matchedFranchiseeId}", Name="${matchedFranchiseeName}" (matchedByParentLpo=${franchiseeMatch.matchedByParentLpo})`
    );

    // 2. Prefix Company Name with "LPO - " if billing === 'lpo'
    const rawCompany = String(customer.company || '').trim();
    const effectiveCompanyName =
      billing === 'lpo'
        ? /^lpo\s*-\s*/i.test(rawCompany)
          ? rawCompany.replace(/^lpo\s*-\s*/i, 'LPO - ')
          : `LPO - ${rawCompany}`
        : rawCompany;

    // 3. Build Selected Services array for ProspectPlus & LPO.Plus
    const serviceInfo = buildSelectedServices(body, {
      ...parentLeadData,
      ...lpoData,
    });

    // 4. Call NetSuite API 2194 (sendNewLeadToNetSuite) unless existingNumericId was already obtained
    let newNumericId = String(body.existingNumericId || '').trim();
    let salesRecordInternalId = body.existingSalesRecordInternalId || undefined;

    if (!newNumericId) {
      const nsResult = await sendNewLeadToNetSuite({
        companyName: effectiveCompanyName,
        customerPhone: customer.phone,
        customerServiceEmail: customer.email,
        industryCategory: 'Other Services',
        campaign: 'LPO Network Onboarding',
        leadSource: '281559', // LPO Network
        source: 'LPO.Plus Portal',
        bucket: 'lpo_network',
        isParentLead: false,
        isChildLead: true,
        isLpoSubcustomer: true,
        is_lpo_subcustomer: 'true',
        parentLeadId: lpoId,
        parentId: lpoId,
        parentCustomer: lpoId,
        franchiseeInternalId: matchedFranchiseeId || undefined,
        franchiseeName: matchedFranchiseeName || undefined,
        salesRepAssigned: 'kerry.oneill@mailplus.com.au',
        initialNotes: customer.instructions || undefined,
        billing,
        jobType,
        service: body.service || serviceInfo.selectedServiceCode,
        serviceInternalId: serviceInfo.selectedServiceInternalId,
        serviceRate: serviceInfo.selectedRate,
        startDate: body.date,
        frequency: getShorthandFrequency(body.frequency),
        preferredTime: body.preferredTime,
        timeConstraintType: body.timeConstraintType || 'AFTER',
        address: {
          street: customer.address,
          city: customer.suburb,
          state: customer.state,
          zip: customer.postcode,
          country: 'Australia',
          lat: customer.coordinates?.lat,
          lng: customer.coordinates?.lng,
        },
        contact: {
          firstName: customer.firstName,
          lastName: customer.lastName,
          title: 'Primary Contact',
          email: customer.email,
          phone: customer.phone,
        },
      });

      if (!nsResult.success || !nsResult.leadId) {
        return NextResponse.json(
          {
            success: false,
            message: nsResult.message || 'Failed to create sub-customer in NetSuite (API 2194).',
          },
          { status: 502, headers: CORS_HEADERS }
        );
      }

      newNumericId = String(nsResult.leadId).trim();
      salesRecordInternalId = nsResult.salesRecordInternalId;
    }

    const nowIso = new Date().toISOString();
    const parentCompanyName =
      body.lpoName ||
      lpoData.companyName ||
      lpoData.name ||
      parentLeadData.companyName ||
      '';
    const parentEmail =
      body.lpoEmail ||
      lpoData.customerEmail ||
      lpoData.email ||
      parentLeadData.customerServiceEmail ||
      parentLeadData.customerEmail ||
      '';

    // 5. Create Sub-Customer Lead Record in ProspectPlus (mailplus-outbound-leads-crm -> leads/{newNumericId})
    const crmLeadDoc: Record<string, any> = {
      id: newNumericId,
      entityId: newNumericId,
      internalId: newNumericId,
      netsuiteId: newNumericId,
      customerInternalId: newNumericId,
      salesRecordInternalId: salesRecordInternalId || null,
      companyName: effectiveCompanyName,
      status: billing === 'lpo' ? 'Signed' : 'Qualified',
      bucket: 'lpo_network',
      campaign: 'LPO Network Onboarding',
      source: 'LPO.Plus Portal',
      leadSource: 'LPO.Plus Portal',
      industryCategory: 'Other Services',
      isParentLead: false,
      isChildLead: true,
      isLpoSubCustomer: true,
      is_lpo_subcustomer: true,
      parentLeadId: lpoId,
      parentCompanyId: lpoId,
      parentId: lpoId,
      parentCustomer: lpoId,
      parentCustomerName: parentCompanyName,
      lpoParentInternalID: lpoId,
      // Franchisee details
      franchisee: matchedFranchiseeName || 'Unassigned',
      franchiseeId: matchedFranchiseeId || null,
      franchiseeInternalId: matchedFranchiseeId || null,
      franchisee_id: matchedFranchiseeId || null,
      franchisee_name: matchedFranchiseeName || null,
      franchiseeEmail: matchedFranchiseeEmail || null,
      franchiseePhone: matchedFranchiseePhone || null,
      // Primary Contact details
      contactName: `${customer.firstName || ''} ${customer.lastName || ''}`.trim(),
      firstName: customer.firstName || '',
      lastName: customer.lastName || '',
      customerEmail: customer.email || '',
      email: customer.email || '',
      customerServiceEmail: customer.email || '',
      invoiceEmail: billing === 'lpo' ? parentEmail || customer.email : customer.email,
      customerPhone: customer.phone || '',
      phone: customer.phone || '',
      // Address fields (flat + nested for full ProspectPlus compatibility)
      address1: customer.address || '',
      street: customer.address || '',
      city: customer.suburb || '',
      suburb: customer.suburb || '',
      state: customer.state || '',
      zip: customer.postcode || '',
      postcode: customer.postcode || '',
      country: 'Australia',
      latitude: customer.coordinates?.lat ?? null,
      longitude: customer.coordinates?.lng ?? null,
      address: {
        addr1: customer.address || '',
        street: customer.address || '',
        city: customer.suburb || '',
        state: customer.state || '',
        zip: customer.postcode || '',
        country: 'Australia',
        lat: customer.coordinates?.lat,
        lng: customer.coordinates?.lng,
      },
      shippingAddress: {
        addr1: customer.address || '',
        street: customer.address || '',
        city: customer.suburb || '',
        state: customer.state || '',
        zip: customer.postcode || '',
        country: 'Australia',
        lat: customer.coordinates?.lat,
        lng: customer.coordinates?.lng,
      },
      billingAddress: {
        addr1: customer.address || '',
        street: customer.address || '',
        city: customer.suburb || '',
        state: customer.state || '',
        zip: customer.postcode || '',
        country: 'Australia',
      },
      // Selected Service(s) from the Job Creation Form
      services: serviceInfo.services,
      selectedServiceOption: serviceInfo.selectedServiceCode,
      ampoRate: serviceInfo.ampoRate,
      pmpoRate: serviceInfo.pmpoRate,
      packageRate: serviceInfo.packageRate,
      additionalBagRate: serviceInfo.additionalBagRate,
      monthlyValue: serviceInfo.monthlyValue,
      mrr: serviceInfo.monthlyValue,
      estimatedMrr: serviceInfo.monthlyValue,
      // Job & Billing Metadata
      billing,
      jobType,
      preferredTime: body.preferredTime || '',
      timeConstraintType: body.timeConstraintType || 'AFTER',
      deliveryInstructions: customer.instructions || '',
      notes: customer.instructions || '',
      salesRepAssigned: 'Kerry O\'Neill',
      salesRepAssignedEmail: 'kerry.oneill@mailplus.com.au',
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const crmLeadRef = prospectDb.collection('leads').doc(newNumericId);
    await crmLeadRef.set(crmLeadDoc, { merge: true });

    // Create Contact & Activity subcollections in ProspectPlus
    await crmLeadRef.collection('contacts').doc('primary').set(
      {
        id: 'primary',
        name: `${customer.firstName || ''} ${customer.lastName || ''}`.trim() || 'Primary Contact',
        firstName: customer.firstName || '',
        lastName: customer.lastName || '',
        email: customer.email || '',
        phone: customer.phone || '',
        title: 'Primary Contact',
        role: 'Primary',
        decisionMaker: true,
        receiveInvoices: billing === 'customer',
        createdAt: nowIso,
      },
      { merge: true }
    );

    const freqDisplay = Array.isArray(serviceInfo.services[0]?.frequency)
      ? (serviceInfo.services[0].frequency as string[]).join(', ')
      : 'Adhoc';
    await crmLeadRef.collection('activity').add({
      id: `act_${Date.now()}`,
      type: 'Note',
      notes: `Sub-customer created via LPO.Plus Portal under parent LPO ${parentCompanyName || lpoId} (${lpoId}). Franchisee: ${matchedFranchiseeName || 'Unassigned'} (${matchedFranchiseeId || 'N/A'}). Billing: ${billing.toUpperCase()}. Selected service: ${serviceInfo.selectedServiceCode} ($${serviceInfo.selectedRate.toFixed(2)}, ${freqDisplay}, Start: ${serviceInfo.services[0]?.startDate || ''}).`,
      date: nowIso,
      author: parentEmail || 'LPO.Plus Portal',
      syncedWithNetSuite: true,
    });

    // 6. Create Sub-Customer in LPO.Plus (lpoconnect -> lpo/{lpoId}/customers/{newNumericId})
    const initialLpoCustomerStatus =
      billing === 'lpo' ? 'Active' : "Awaiting T&C's to be Accepted";

    const linkedZeeDetails = matchedFranchiseeName
      ? [
          matchedFranchiseeEmail
            ? `${matchedFranchiseeName}, ${matchedFranchiseeEmail}`
            : matchedFranchiseeName,
        ]
      : [];

    const lpoCustomerDoc: Record<string, any> = {
      id: newNumericId,
      companyId: newNumericId,
      customerInternalId: newNumericId,
      netsuiteId: newNumericId,
      salesRecordInternalId: salesRecordInternalId || null,
      lpoParentInternalID: lpoId,
      lpo_id: lpoId,
      companyName: effectiveCompanyName,
      company_name: effectiveCompanyName,
      firstName: customer.firstName || '',
      first_name: customer.firstName || '',
      lastName: customer.lastName || '',
      last_name: customer.lastName || '',
      customerEmail: customer.email || '',
      email: customer.email || '',
      customerPhone: customer.phone || '',
      phone: customer.phone || '',
      address1: customer.address || '',
      city: customer.suburb || '',
      state: customer.state || '',
      postcode: customer.postcode || '',
      zip: customer.postcode || '',
      coordinates: customer.coordinates || null,
      instructions: customer.instructions || '',
      franchisee: matchedFranchiseeId || '',
      franchiseeText: matchedFranchiseeName || '',
      linkedZeeDetails,
      billing,
      jobType,
      jobtype: jobType,
      status: initialLpoCustomerStatus,
      services: serviceInfo.services,
      lpoServiceAMPORate: String(
        lpoData.lpoServiceAMPORate || serviceInfo.ampoRate?.toFixed(2) || '10.00'
      ),
      lpoServiceAMPOInternalID: String(
        lpoData.lpoServiceAMPOInternalID ||
          (serviceInfo.selectedServiceCode === 'AMPO'
            ? serviceInfo.selectedServiceInternalId
            : '501')
      ),
      lpoServicePMPORate: String(
        lpoData.lpoServicePMPORate || serviceInfo.pmpoRate?.toFixed(2) || '10.00'
      ),
      lpoServicePMPOInternalID: String(
        lpoData.lpoServicePMPOInternalID ||
          (serviceInfo.selectedServiceCode === 'PMPO'
            ? serviceInfo.selectedServiceInternalId
            : '502')
      ),
      lpoServiceAMPOPMPORate: String(
        lpoData.lpoServiceAMPOPMPORate || serviceInfo.packageRate?.toFixed(2) || '20.00'
      ),
      lpoServiceAMPOPMPOInternalID: String(
        lpoData.lpoServiceAMPOPMPOInternalID ||
          (serviceInfo.selectedServiceCode === 'Package: AMPO & PMPO'
            ? serviceInfo.selectedServiceInternalId
            : '76')
      ),
      lpoServiceAdditionalBagRate: String(
        lpoData.lpoServiceAdditionalLPOBagRate ||
          lpoData.lpoServiceAdditionalBagRate ||
          serviceInfo.additionalBagRate ||
          '0'
      ),
      lpoServiceAdditionalLPOBagRate: String(
        lpoData.lpoServiceAdditionalLPOBagRate ||
          lpoData.lpoServiceAdditionalBagRate ||
          serviceInfo.additionalBagRate ||
          '0'
      ),
      lpoServiceAdditionalBagInternalID: String(
        lpoData.lpoServiceAdditionalLPOBagInternalID ||
          lpoData.lpoServiceAdditionalBagInternalID ||
          ''
      ),
      lpoServiceAdditionalLPOBagInternalID: String(
        lpoData.lpoServiceAdditionalLPOBagInternalID ||
          lpoData.lpoServiceAdditionalBagInternalID ||
          ''
      ),
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    };

    try {
      await lpoConnectDb
        .collection('lpo')
        .doc(lpoId)
        .collection('customers')
        .doc(newNumericId)
        .set(lpoCustomerDoc, { merge: true });
    } catch (lpoWriteErr) {
      console.warn(
        `[create-subcustomer] Warning writing lpo/${lpoId}/customers/${newNumericId} in lpoconnect (will also be ensured by lpo-connect function):`,
        lpoWriteErr
      );
    }

    return NextResponse.json(
      {
        success: true,
        customerInternalId: newNumericId,
        leadId: newNumericId,
        salesRecordInternalId: salesRecordInternalId || null,
        companyName: effectiveCompanyName,
        franchisee: matchedFranchiseeId,
        franchiseeText: matchedFranchiseeName,
        franchiseeEmail: matchedFranchiseeEmail,
        franchiseePhone: matchedFranchiseePhone,
        status: initialLpoCustomerStatus,
        services: serviceInfo.services,
        message: 'Sub-customer created in NetSuite, ProspectPlus, and LPO.Plus.',
      },
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    console.error('[API /api/lpo-plus/create-subcustomer Error]:', error);
    return NextResponse.json(
      {
        success: false,
        message: error.message || 'Internal server error while creating LPO sub-customer.',
      },
      { status: 500, headers: CORS_HEADERS }
    );
  }
}
