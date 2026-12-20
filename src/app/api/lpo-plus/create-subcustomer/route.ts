import { createHash } from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getLpoConnectDb } from '@/lib/lpo-connect-db';
import { generateSearchKeywords } from '@/lib/search/search-utils';
import { generateRandomAlphanumeric } from '@/lib/prospect-plus-id';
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
  customerEntityId?: string;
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
  ampoRate: number;
  pmpoRate: number;
  packageRate: number;
  additionalBagRate: number | null;
} {
  const { service, serviceInternalId, serviceRate, jobType, frequency, date } = payload;

  const defaultAmpoRate =
    parseFloat(String(lpoData.lpoServiceAMPORate || lpoData.ampoRate || '10')) || 10;
  const defaultPmpoRate =
    parseFloat(String(lpoData.lpoServicePMPORate || lpoData.pmpoRate || '10')) || 10;
  const defaultPackageRate =
    parseFloat(String(lpoData.lpoServiceAMPOPMPORate || lpoData.packageRate || '20')) || 20;
  const rawAdditionalBag =
    payload.additionalBagRate ??
    lpoData.lpoServiceAdditionalLPOBagRate ??
    lpoData.lpoServiceAdditionalBagRate ??
    lpoData.additionalBagRate ??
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
    const unprefixedCompany = rawCompany.replace(/^lpo\s*-\s*/i, '').trim();
    const effectiveCompanyName =
      billing === 'lpo'
        ? `LPO - ${unprefixedCompany}`
        : rawCompany;

    // 3. Deduplicate & guard against concurrent/duplicate NetSuite API 2527 calls
    let newNumericId = String(body.existingNumericId || '').trim();
    let salesRecordInternalId = body.existingSalesRecordInternalId || undefined;
    let resolvedCustomerEntityId = body.customerEntityId || undefined;

    const normalizeText = (val: unknown) => String(val || '').trim().toLowerCase();
    const normalizeCompany = (val: unknown) =>
      normalizeText(val).replace(/^lpo\s*-\s*/i, '').trim();

    if (!newNumericId) {
      const targetCompanyNorm = normalizeCompany(unprefixedCompany);
      const targetEmailNorm = normalizeText(customer.email);
      const targetAddressNorm = normalizeText(customer.address);
      const targetPostcodeNorm = normalizeText(customer.postcode);

      // 3a. Check existing sub-customers in lpoconnect (lpo/{lpoId}/customers)
      try {
        const existingCustomersSnap = await lpoConnectDb
          .collection('lpo')
          .doc(lpoId)
          .collection('customers')
          .get();

        for (const cDoc of existingCustomersSnap.docs) {
          const cData = cDoc.data() || {};
          const cCompanyNorm = normalizeCompany(cData.companyName || cData.company_name || cData.company);
          const cEmailNorm = normalizeText(cData.customerEmail || cData.email);
          const cAddressNorm = normalizeText(cData.address1 || cData.street || cData.address);
          const cPostcodeNorm = normalizeText(cData.postcode || cData.zip);

          const sameCompany = Boolean(targetCompanyNorm && cCompanyNorm === targetCompanyNorm);
          const sameEmail = Boolean(targetEmailNorm && cEmailNorm === targetEmailNorm);
          const sameAddress = Boolean(
            targetAddressNorm &&
              targetPostcodeNorm &&
              cAddressNorm === targetAddressNorm &&
              cPostcodeNorm === targetPostcodeNorm
          );

          if (sameCompany && (sameEmail || sameAddress)) {
            newNumericId = cDoc.id;
            salesRecordInternalId =
              cData.salesRecordInternalID || cData.salesRecordInternalId || salesRecordInternalId;
            resolvedCustomerEntityId =
              cData.customerEntityId || cData.entityId || resolvedCustomerEntityId;
            console.log(
              `[create-subcustomer] Reusing existing sub-customer lpo/${lpoId}/customers/${newNumericId} (skipped NetSuite 2527)`
            );
            break;
          }
        }
      } catch (dedupErr) {
        console.warn(`[create-subcustomer] Existing sub-customer check failed for LPO ${lpoId}:`, dedupErr);
      }

      // 3b. Acquire short-lived idempotency lock to prevent concurrent double-submits
      const lockKey = createHash('sha256')
        .update(`${lpoId}|${targetCompanyNorm}|${targetEmailNorm}|${targetAddressNorm}|${targetPostcodeNorm}`)
        .digest('hex')
        .slice(0, 32);
      const lockRef = lpoConnectDb
        .collection('lpo')
        .doc(lpoId)
        .collection('subcustomer_locks')
        .doc(lockKey);

      let lockAcquired = false;
      if (!newNumericId) {
        const lockOutcome = await lpoConnectDb.runTransaction(async (tx) => {
          const lockSnap = await tx.get(lockRef);
          if (lockSnap.exists) {
            const d = lockSnap.data() || {};
            if (d.status === 'completed' && d.customerInternalId) {
              return {
                action: 'reuse' as const,
                customerInternalId: String(d.customerInternalId),
                salesRecordInternalId: d.salesRecordInternalId || undefined,
                customerEntityId: d.customerEntityId || undefined,
              };
            }
            if (d.status === 'in_progress' && Date.now() - Number(d.updatedAtMs || 0) < 120_000) {
              return { action: 'conflict' as const };
            }
          }
          tx.set(lockRef, {
            status: 'in_progress',
            updatedAtMs: Date.now(),
            company: unprefixedCompany,
            email: targetEmailNorm,
          });
          return { action: 'acquired' as const };
        });

        if (lockOutcome.action === 'conflict') {
          return NextResponse.json(
            {
              success: false,
              message: 'Sub-customer creation is already in progress. Please wait a moment and try again.',
            },
            { status: 409, headers: CORS_HEADERS }
          );
        }
        if (lockOutcome.action === 'reuse') {
          newNumericId = lockOutcome.customerInternalId;
          salesRecordInternalId = lockOutcome.salesRecordInternalId || salesRecordInternalId;
          resolvedCustomerEntityId = lockOutcome.customerEntityId || resolvedCustomerEntityId;
          console.log(
            `[create-subcustomer] Reusing completed lock sub-customer ${newNumericId} for LPO ${lpoId}`
          );
        } else {
          lockAcquired = true;
        }
      }

      if (!newNumericId) {
        const NETSUITE_2527_URL =
          'https://1048144.extforms.netsuite.com/app/site/hosting/scriptlet.nl?script=2527&deploy=1&compid=1048144&ns-at=AAEJ7tMQJX8dMLsjS5TGMacB9-M8pUB6q50I_ptxbLYqKZ_HR3c';
        const nsParams = new URLSearchParams({
          lpo_id: lpoId,
          company: unprefixedCompany,
          firstName: customer.firstName || '',
          lastName: customer.lastName || '',
          email: customer.email || '',
          phone: customer.phone || '',
          address: customer.address || '',
          street: customer.address || '',
          suburb: customer.suburb || '',
          state: customer.state || '',
          postcode: customer.postcode || '',
          lat: (customer.coordinates?.lat ?? '').toString(),
          lng: (customer.coordinates?.lng ?? '').toString(),
          service_name: body.service || 'null',
          service_internal_id: body.serviceInternalId || 'null',
          billing,
          jobType,
          startDate: body.date || new Date().toISOString().split('T')[0],
          frequency: getShorthandFrequency(body.frequency),
          preferredTime: body.preferredTime || '',
          timeConstraintType: body.timeConstraintType || 'AFTER',
        });
        if (matchedFranchiseeId) {
          nsParams.append('franchisee_id', matchedFranchiseeId);
          nsParams.append('franchisee', matchedFranchiseeId);
        }
        if (matchedFranchiseeName) {
          nsParams.append('franchisee_name', matchedFranchiseeName);
        }

        try {
          const nsResp = await fetch(`${NETSUITE_2527_URL}&${nsParams.toString()}`);
          const nsText = await nsResp.text();
          let nsResult: any = {};
          try {
            nsResult = JSON.parse(nsText);
          } catch {
            if (lockAcquired) {
              await lockRef.set({ status: 'failed', updatedAtMs: Date.now() }, { merge: true }).catch(() => {});
            }
            return NextResponse.json(
              {
                success: false,
                message: `Invalid JSON response from NetSuite 2527: ${nsText}`,
              },
              { status: 502, headers: CORS_HEADERS }
            );
          }

          const returnedId =
            nsResult.customerInternalId || nsResult.leadID || nsResult.leadId || nsResult.internalid || nsResult.id;
          if (!nsResult.success || !returnedId) {
            if (lockAcquired) {
              await lockRef.set({ status: 'failed', updatedAtMs: Date.now() }, { merge: true }).catch(() => {});
            }
            return NextResponse.json(
              {
                success: false,
                message: nsResult.message || 'Failed to create sub-customer in NetSuite (API 2527).',
              },
              { status: 502, headers: CORS_HEADERS }
            );
          }

          newNumericId = String(returnedId).trim();
          salesRecordInternalId =
            nsResult.salesRecordInternalID ||
            nsResult.salesRecordInternalId ||
            salesRecordInternalId;
          resolvedCustomerEntityId =
            nsResult.customerEntityId ||
            nsResult.entityId ||
            resolvedCustomerEntityId;

          if (lockAcquired) {
            await lockRef
              .set(
                {
                  status: 'completed',
                  customerInternalId: newNumericId,
                  salesRecordInternalId: salesRecordInternalId || null,
                  customerEntityId: resolvedCustomerEntityId || null,
                  updatedAtMs: Date.now(),
                },
                { merge: true }
              )
              .catch(() => {});
          }
        } catch (nsErr) {
          if (lockAcquired) {
            await lockRef.set({ status: 'failed', updatedAtMs: Date.now() }, { merge: true }).catch(() => {});
          }
          throw nsErr;
        }
      }
    }

    // Read lpo/{lpoId}/customers/{newNumericId} if written by NetSuite 2527 to enrich service IDs & entityId
    try {
      const subCustSnap = await lpoConnectDb
        .collection('lpo')
        .doc(lpoId)
        .collection('customers')
        .doc(newNumericId)
        .get();
      if (subCustSnap.exists) {
        const subCustData = subCustSnap.data() || {};
        lpoData = { ...lpoData, ...subCustData };
        if (!salesRecordInternalId) {
          salesRecordInternalId =
            subCustData.salesRecordInternalID || subCustData.salesRecordInternalId || undefined;
        }
        if (!resolvedCustomerEntityId) {
          resolvedCustomerEntityId =
            subCustData.customerEntityId || subCustData.entityId || undefined;
        }
      }
    } catch (e) {
      console.warn(
        `[create-subcustomer] Could not read lpo/${lpoId}/customers/${newNumericId} from lpoconnect:`,
        e
      );
    }

    // 4. Build Selected Services array for ProspectPlus & LPO.Plus (now enriched with 2527 service internal IDs)
    const serviceInfo = buildSelectedServices(body, {
      ...parentLeadData,
      ...lpoData,
    });

    const nowIso = new Date().toISOString();
    const parentCompanyName =
      body.lpoName ||
      lpoData.companyName ||
      lpoData.name ||
      parentLeadData.companyName ||
      '';
    const parentEmail =
      body.lpoEmail ||
      lpoData.lpoContactEmail ||
      lpoData.customerEmail ||
      lpoData.email ||
      parentLeadData.customerServiceEmail ||
      parentLeadData.customerEmail ||
      '';

    // Check if lead already has a prospectPlusId
    const existingLeadSnap = await prospectDb.collection('leads').doc(newNumericId).get();
    const existingLeadData = existingLeadSnap.exists ? existingLeadSnap.data() || {} : {};
    const prospectPlusId =
      existingLeadData.prospectPlusId || `MP${generateRandomAlphanumeric(6)}`;
    const entityId =
      resolvedCustomerEntityId ||
      body.customerEntityId ||
      existingLeadData.customerEntityId ||
      existingLeadData.entityId ||
      newNumericId;

    const fullContactName =
      `${customer.firstName || ''} ${customer.lastName || ''}`.trim() || 'Primary Contact';
    const primaryContactItem = {
      id: 'primary',
      name: fullContactName,
      firstName: customer.firstName || '',
      lastName: customer.lastName || '',
      email: customer.email || '',
      phone: customer.phone || '',
      mobile: customer.phone || '',
      title: 'Primary Contact',
      role: 'Primary',
      isPrimary: true,
      decisionMaker: true,
      receiveInvoices: billing === 'customer',
      createdAt: nowIso,
    };

    const crmStatus = billing === 'lpo' ? 'Won' : 'Quote Sent';
    const crmCustomerStatus = billing === 'lpo' ? 'Signed' : 'Quote Sent';

    // 5. Create Sub-Customer Lead Record in ProspectPlus (mailplus-outbound-leads-crm -> leads/{newNumericId})
    const crmLeadDoc: Record<string, any> = {
      id: newNumericId,
      internalid: newNumericId,
      internalId: newNumericId,
      netsuiteId: newNumericId,
      customerInternalId: newNumericId,
      entityId,
      customerEntityId: entityId,
      prospectPlusId,
      salesRecordInternalId: salesRecordInternalId || existingLeadData.salesRecordInternalId || null,
      companyName: effectiveCompanyName,
      tradingName: unprefixedCompany,
      status: crmStatus,
      customerStatus: crmCustomerStatus,
      netsuiteLeadStatus: billing === 'lpo' ? 'CUSTOMER - Signed' : 'SUSPECT - Qualified',
      bucket: 'lpo_network',
      campaign: 'LPO Network Onboarding',
      campaignName: 'LPO Network Onboarding',
      customerCampaign: 'LPO Network Onboarding',
      source: 'LPO.Plus Portal',
      leadSource: 'LPO.Plus Portal',
      customerSource: 'LPO Network Onboarding',
      leadType: 'Service',
      industryCategory: 'Other Services',
      isParentLead: false,
      isChildLead: true,
      isChildSite: true,
      isLpoSubCustomer: true,
      is_lpo_subcustomer: true,
      parentLeadId: lpoId,
      parentCompanyId: lpoId,
      parentId: lpoId,
      parentCustomer: lpoId,
      parentCustomerName: parentCompanyName,
      lpoParentInternalID: lpoId,
      lpoLeadId: parentLeadData.lpoLeadId || null,
      lpoLeadName: parentLeadData.lpoLeadName || parentCompanyName || null,
      // Franchisee details
      franchisee: matchedFranchiseeName || 'Unassigned',
      franchiseeName: matchedFranchiseeName || 'Unassigned',
      franchiseeId: matchedFranchiseeId || null,
      franchiseeInternalId: matchedFranchiseeId || null,
      franchisee_id: matchedFranchiseeId || null,
      franchisee_name: matchedFranchiseeName || null,
      franchiseeEmail: matchedFranchiseeEmail || null,
      franchiseePhone: matchedFranchiseePhone || null,
      // Primary Contact details
      contactName: fullContactName,
      firstName: customer.firstName || '',
      lastName: customer.lastName || '',
      customerEmail: customer.email || '',
      email: customer.email || '',
      customerServiceEmail: customer.email || '',
      invoiceEmail: billing === 'lpo' ? parentEmail || customer.email : customer.email,
      customerPhone: customer.phone || '',
      phone: customer.phone || '',
      contacts: [primaryContactItem],
      contactCount: 1,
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
        address1: customer.address || '',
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
        address1: customer.address || '',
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
        address1: customer.address || '',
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
      salesRep: "Kerry O'Neill",
      salesRepAssigned: "Kerry O'Neill",
      salesRepAssignedEmail: 'kerry.oneill@mailplus.com.au',
      assignedTo: "Kerry O'Neill",
      assignedToName: "Kerry O'Neill",
      assignedToEmail: 'kerry.oneill@mailplus.com.au',
      accountManagerAssigned: parentLeadData.accountManagerAssigned || "Kerry O'Neill",
      syncedWithNetSuite: true,
      netSuiteSyncStatus: 'synced',
      dateLeadEntered: existingLeadData.dateLeadEntered || nowIso,
      signedUpAt: billing === 'lpo' ? existingLeadData.signedUpAt || nowIso : null,
      createdAt: existingLeadData.createdAt || nowIso,
      updatedAt: nowIso,
    };

    // Generate universal search keywords so ProspectPlus Account Lookup & Global Search find it by any term
    crmLeadDoc.searchKeywords = generateSearchKeywords(crmLeadDoc);

    const crmLeadRef = prospectDb.collection('leads').doc(newNumericId);
    await crmLeadRef.set(crmLeadDoc, { merge: true });

    const contactSearchKeywords = generateSearchKeywords({
      companyName: effectiveCompanyName,
      tradingName: unprefixedCompany,
      contactName: fullContactName,
      email: customer.email,
      phone: customer.phone,
    });

    await crmLeadRef.collection('contacts').doc('primary').set(
      {
        ...primaryContactItem,
        searchKeywords: contactSearchKeywords,
      },
      { merge: true }
    );

    const freqDisplay = Array.isArray(serviceInfo.services[0]?.frequency)
      ? (serviceInfo.services[0].frequency as string[]).join(', ')
      : 'Adhoc';
    const activityEntry = {
      id: `act_${Date.now()}`,
      type: 'Note',
      notes: `Sub-customer created via LPO.Plus Portal under parent LPO ${parentCompanyName || lpoId} (${lpoId}). Franchisee: ${matchedFranchiseeName || 'Unassigned'} (${matchedFranchiseeId || 'N/A'}). Billing: ${billing.toUpperCase()}. Selected service: ${serviceInfo.selectedServiceCode} ($${serviceInfo.selectedRate.toFixed(2)}, ${freqDisplay}, Start: ${serviceInfo.services[0]?.startDate || ''}).`,
      date: nowIso,
      author: parentEmail || 'LPO.Plus Portal',
      syncedWithNetSuite: true,
    };
    await crmLeadRef.collection('activity').doc(`lpo_subcustomer_${newNumericId}`).set(activityEntry, { merge: true });

    // If billing === 'lpo' (active signed sub-customer), also mirror to `companies/{newNumericId}`
    if (billing === 'lpo') {
      const crmCompanyRef = prospectDb.collection('companies').doc(newNumericId);
      await crmCompanyRef.set(
        {
          ...crmLeadDoc,
          isCompany: true,
          status: 'Won',
          customerStatus: 'Signed',
        },
        { merge: true }
      );
      await crmCompanyRef.collection('contacts').doc('primary').set(
        {
          ...primaryContactItem,
          searchKeywords: contactSearchKeywords,
        },
        { merge: true }
      );
      await crmCompanyRef
        .collection('activity')
        .doc(`lpo_subcustomer_${newNumericId}`)
        .set(activityEntry, { merge: true });
    }

    // Link newNumericId in parent LPO's `createdChildLeadIds` in CRM (`leads`, `companies`, `lpo_leads`)
    try {
      await prospectDb
        .collection('leads')
        .doc(lpoId)
        .set({ createdChildLeadIds: FieldValue.arrayUnion(newNumericId) }, { merge: true });
      const parentCompRef = prospectDb.collection('companies').doc(lpoId);
      const parentCompSnap = await parentCompRef.get();
      if (parentCompSnap.exists) {
        await parentCompRef.set(
          { createdChildLeadIds: FieldValue.arrayUnion(newNumericId) },
          { merge: true }
        );
      }
      if (parentLeadData.lpoLeadId) {
        await prospectDb
          .collection('lpo_leads')
          .doc(String(parentLeadData.lpoLeadId))
          .set({ createdChildLeadIds: FieldValue.arrayUnion(newNumericId) }, { merge: true });
      }
    } catch (linkErr) {
      console.warn(`[create-subcustomer] Warning updating createdChildLeadIds on parent LPO ${lpoId}:`, linkErr);
    }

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
      customerEntityId: entityId,
      salesRecordInternalId: salesRecordInternalId || null,
      lpoParentInternalID: lpoId,
      lpo_id: lpoId,
      companyName: unprefixedCompany,
      company_name: unprefixedCompany,
      firstName: customer.firstName || '',
      first_name: customer.firstName || '',
      lastName: customer.lastName || '',
      last_name: customer.lastName || '',
      customerEmail: customer.email || '',
      email: customer.email || '',
      customerServiceEmail: customer.email || '',
      customerPhone: customer.phone || '',
      phone: customer.phone || '',
      address1: customer.address || '',
      street: customer.address || '',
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
      lpoServiceAMPORate: String(serviceInfo.ampoRate),
      lpoServiceAMPOInternalID: String(
        lpoData.lpoServiceAMPOInternalID ||
          (serviceInfo.selectedServiceCode === 'AMPO'
            ? serviceInfo.selectedServiceInternalId
            : '501')
      ),
      lpoServicePMPORate: String(serviceInfo.pmpoRate),
      lpoServicePMPOInternalID: String(
        lpoData.lpoServicePMPOInternalID ||
          (serviceInfo.selectedServiceCode === 'PMPO'
            ? serviceInfo.selectedServiceInternalId
            : '502')
      ),
      lpoServiceAMPOPMPORate: String(serviceInfo.packageRate),
      lpoServiceAMPOPMPOInternalID: String(
        lpoData.lpoServiceAMPOPMPOInternalID ||
          (serviceInfo.selectedServiceCode === 'Package: AMPO & PMPO'
            ? serviceInfo.selectedServiceInternalId
            : '76')
      ),
      lpoServiceAdditionalBagRate: String(serviceInfo.additionalBagRate ?? '0'),
      lpoServiceAdditionalLPOBagRate: String(serviceInfo.additionalBagRate ?? '0'),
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
        `[create-subcustomer] Warning writing lpo/${lpoId}/customers/${newNumericId} in lpoconnect:`,
        lpoWriteErr
      );
    }

    return NextResponse.json(
      {
        success: true,
        customerInternalId: newNumericId,
        leadId: newNumericId,
        prospectPlusId,
        salesRecordInternalId: salesRecordInternalId || null,
        companyName: unprefixedCompany,
        crmCompanyName: effectiveCompanyName,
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
