import { Lead, ServiceSelection } from '@/lib/types';
import {
  resolveCanonicalServiceIdentity,
  deduplicateCompanyServices,
} from '@/lib/invoice-services-catalog';
import {
  CustomerScheduleDriftItem,
  CustomerScheduledVisit,
  DailyRunException,
  RecurrenceCadence,
  RUN_DAYS_OF_WEEK,
  RunDayOfWeek,
  RunLocationEndpoint,
  RunServiceFlowType,
  RunShiftSlot,
  RunStopLocationType,
} from '@/lib/run-schedule-types';

const DAY_TOKEN_MAP: Record<string, RunDayOfWeek> = {
  mon: 'Mon',
  monday: 'Mon',
  tue: 'Tue',
  tues: 'Tue',
  tuesday: 'Tue',
  wed: 'Wed',
  weds: 'Wed',
  wednesday: 'Wed',
  thu: 'Thu',
  thur: 'Thu',
  thurs: 'Thu',
  thursday: 'Thu',
  fri: 'Fri',
  friday: 'Fri',
};

/**
 * Normalizes any raw service frequency value (array of days, comma-separated string,
 * preset string like 'Daily', 'Mon - Fri', 'Weekly', 'Fortnightly', 'Monthly', 'Adhoc')
 * into structured active days and recurrence cadence.
 */
export function parseServiceFrequencyToDays(
  frequency: ServiceSelection['frequency'] | undefined | null
): {
  activeDays: RunDayOfWeek[];
  cadence: RecurrenceCadence;
  rawLabel: string;
} {
  if (!frequency) {
    return {
      activeDays: [...RUN_DAYS_OF_WEEK],
      cadence: 'weekly',
      rawLabel: 'Daily (Mon-Fri)',
    };
  }

  if (Array.isArray(frequency)) {
    const matchedDays = new Set<RunDayOfWeek>();
    let isAdhoc = false;
    let isFortnightly = false;
    let isMonthly = false;

    for (const item of frequency) {
      const token = String(item || '').trim().toLowerCase();
      if (!token) continue;
      if (token.includes('adhoc') || token.includes('ad-hoc') || token.includes('on call') || token.includes('as required')) {
        isAdhoc = true;
      } else if (token.includes('fortnight')) {
        isFortnightly = true;
      } else if (token.includes('month')) {
        isMonthly = true;
      } else if (token === 'daily' || token === 'mon-fri' || token === 'mon - fri' || token === 'weekdays') {
        RUN_DAYS_OF_WEEK.forEach((d) => matchedDays.add(d));
      } else if (DAY_TOKEN_MAP[token]) {
        matchedDays.add(DAY_TOKEN_MAP[token]);
      } else {
        for (const [k, dayVal] of Object.entries(DAY_TOKEN_MAP)) {
          if (token.startsWith(k)) {
            matchedDays.add(dayVal);
          }
        }
      }
    }

    const ordered = RUN_DAYS_OF_WEEK.filter((d) => matchedDays.has(d));
    const cadence: RecurrenceCadence = isAdhoc && ordered.length === 0
      ? 'adhoc'
      : isFortnightly
      ? 'fortnightly'
      : isMonthly
      ? 'monthly'
      : 'weekly';

    if (ordered.length === 0 && cadence !== 'adhoc') {
      return {
        activeDays: ['Mon'],
        cadence,
        rawLabel: frequency.join(', '),
      };
    }

    return {
      activeDays: ordered,
      cadence,
      rawLabel: frequency.join(', '),
    };
  }

  const rawStr = String(frequency).trim();
  const lower = rawStr.toLowerCase();

  if (!lower) {
    return {
      activeDays: [...RUN_DAYS_OF_WEEK],
      cadence: 'weekly',
      rawLabel: 'Daily (Mon-Fri)',
    };
  }

  if (
    lower === 'adhoc' ||
    lower === 'ad-hoc' ||
    lower === 'ad hoc' ||
    lower.includes('as required') ||
    lower.includes('on call') ||
    lower.includes('on-demand')
  ) {
    return {
      activeDays: [],
      cadence: 'adhoc',
      rawLabel: rawStr,
    };
  }

  let cadence: RecurrenceCadence = 'weekly';
  if (lower.includes('fortnight')) {
    cadence = 'fortnightly';
  } else if (lower.includes('month')) {
    cadence = 'monthly';
  }

  if (
    lower === 'daily' ||
    lower === 'mon-fri' ||
    lower === 'mon - fri' ||
    lower === 'monday - friday' ||
    lower === 'monday to friday' ||
    lower === '5 days' ||
    lower === 'weekdays' ||
    lower === 'every day'
  ) {
    return {
      activeDays: [...RUN_DAYS_OF_WEEK],
      cadence,
      rawLabel: rawStr,
    };
  }

  // Extract explicit day tokens from strings like "Mon, Wed, Fri" or "Weekly (Tue)"
  const matchedDays = new Set<RunDayOfWeek>();
  const parts = lower.split(/[\s,;/()+-]+/).filter(Boolean);
  for (const part of parts) {
    if (DAY_TOKEN_MAP[part]) {
      matchedDays.add(DAY_TOKEN_MAP[part]);
    }
  }

  if (matchedDays.size > 0) {
    return {
      activeDays: RUN_DAYS_OF_WEEK.filter((d) => matchedDays.has(d)),
      cadence,
      rawLabel: rawStr,
    };
  }

  // Handle "2x/week", "3 days", "twice a week" etc.
  if (lower.includes('3') || lower.includes('three') || lower.includes('thrice')) {
    return {
      activeDays: ['Mon', 'Wed', 'Fri'],
      cadence,
      rawLabel: rawStr,
    };
  }
  if (lower.includes('2') || lower.includes('twice') || lower.includes('two')) {
    return {
      activeDays: ['Tue', 'Thu'],
      cadence,
      rawLabel: rawStr,
    };
  }

  if (
    lower.includes('weekly') ||
    lower.includes('fortnight') ||
    lower.includes('month') ||
    lower.includes('once') ||
    lower.includes('1')
  ) {
    return {
      activeDays: ['Mon'],
      cadence,
      rawLabel: rawStr,
    };
  }

  // Default fallback for active recurring services with unrecognized string
  return {
    activeDays: [...RUN_DAYS_OF_WEEK],
    cadence: 'weekly',
    rawLabel: rawStr,
  };
}

/**
 * Determines whether a service is performed in the AM run, PM run, or both (e.g. Package: AMPO & PMPO).
 * Returns null for purely administrative/non-visit billing items (like Fuel Surcharge or Account Admin Fee).
 */
export function classifyServiceShifts(
  serviceName: string,
  serviceId?: string
): RunShiftSlot[] | null {
  const rawUpper = (serviceName || '').toUpperCase().trim();
  if (!rawUpper) return null;

  // Exclude non-physical administrative fee items first
  if (
    rawUpper.includes('ADMIN FEE') ||
    rawUpper.includes('FUEL SURCHARGE') ||
    rawUpper.includes('CARD FEE') ||
    rawUpper.includes('LATE FEE')
  ) {
    return null;
  }

  const canonical = resolveCanonicalServiceIdentity({
    id: serviceId,
    name: serviceName,
  });
  const nameUpper = (
    canonical.matched
      ? canonical.code || canonical.netsuiteItemName || serviceName
      : serviceName || ''
  )
    .toUpperCase()
    .trim();
  const idStr = String(
    (canonical.matched ? canonical.itemId : undefined) || serviceId || ''
  ).trim();

  if (!nameUpper) return null;

  if (
    nameUpper.includes('ADMIN FEE') ||
    nameUpper.includes('FUEL SURCHARGE') ||
    nameUpper.includes('CARD FEE') ||
    nameUpper.includes('LATE FEE')
  ) {
    return null;
  }

  // Combined AMPO & PMPO packages require both a morning visit and an afternoon visit
  if (
    (nameUpper.includes('AMPO') && nameUpper.includes('PMPO')) ||
    ['6', '15', '16'].includes(idStr)
  ) {
    return ['AM', 'PM'];
  }

  // Morning services (AMPO, AMST, PO Box clearance)
  if (
    nameUpper.includes('AMPO') ||
    nameUpper.includes('AMST') ||
    nameUpper.includes('MORNING') ||
    ['1', '7', '8', '9', '10', '11', '12', '13', '14', '18', '19', '25', '28'].includes(idStr)
  ) {
    return ['AM'];
  }

  // Afternoon services (PMPO, Parcel Pickup, LocalMile, Outgoing Mail)
  if (
    nameUpper.includes('PMPO') ||
    nameUpper.includes('PARCEL') ||
    nameUpper.includes('LOCALMILE') ||
    nameUpper.includes('SHIPMATE') ||
    nameUpper.includes('AFTERNOON') ||
    ['2', '21', '22', '506', '8981'].includes(idStr)
  ) {
    return ['PM'];
  }

  // Banking, Hand-to-Hand (H2H), DX, Interoffice Courier — default to AM unless paired with PM
  if (
    nameUpper.includes('BANK') ||
    nameUpper === 'CB' ||
    nameUpper.startsWith('CB:') ||
    nameUpper === 'EB' ||
    nameUpper.includes('PETTY CASH') ||
    nameUpper.includes('H2H') ||
    nameUpper.includes('DX') ||
    nameUpper.includes('INTEROFFICE')
  ) {
    return ['AM'];
  }

  // Default custom or general courier service to AM (user can toggle shift to PM at any time)
  return ['AM'];
}

export function addMinutesToTime24(time24: string, minutesToAdd: number): string {
  const match = /^(\d{1,2}):(\d{2})$/.exec((time24 || '').trim());
  if (!match) return '09:00';
  const hours = parseInt(match[1], 10);
  const mins = parseInt(match[2], 10);
  const total = Math.max(0, Math.min(23 * 60 + 59, hours * 60 + mins + minutesToAdd));
  const nextH = Math.floor(total / 60);
  const nextM = total % 60;
  return `${String(nextH).padStart(2, '0')}:${String(nextM).padStart(2, '0')}`;
}

export function formatTime24To12h(time24?: string): string {
  if (!time24) return '—';
  const match = /^(\d{1,2}):(\d{2})$/.exec(time24.trim());
  if (!match) return time24;
  const h = parseInt(match[1], 10);
  const m = match[2];
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${m} ${period}`;
}

/**
 * Extracts raw ServiceSelection items from a customer record, falling back to
 * ampoRate / pmpoRate / packageRate if `company.services` is empty.
 */
export function extractCustomerServicesForSchedule(customer: Partial<Lead>): ServiceSelection[] {
  const rawServices = Array.isArray(customer.services) ? customer.services : [];
  const deduped = deduplicateCompanyServices(rawServices);
  if (deduped.length > 0) {
    return deduped;
  }

  const fallback: ServiceSelection[] = [];
  if (Number(customer.packageRate) > 0) {
    fallback.push({
      id: '6',
      name: 'Package: AMPO & PMPO',
      frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      rate: Number(customer.packageRate),
    });
  } else {
    if (Number(customer.ampoRate) > 0) {
      fallback.push({
        id: '1',
        name: 'AMPO',
        frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        rate: Number(customer.ampoRate),
      });
    }
    if (Number(customer.pmpoRate) > 0) {
      fallback.push({
        id: '2',
        name: 'PMPO',
        frequency: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
        rate: Number(customer.pmpoRate),
      });
    }
  }

  return fallback;
}

export function isBankingServiceName(serviceName: string, serviceId?: string): boolean {
  const upper = (serviceName || '').toUpperCase().trim();
  const idStr = String(serviceId || '').trim();
  return (
    upper.includes('BANK') ||
    upper === 'CB' ||
    upper.startsWith('CB:') ||
    upper.includes('EXPRESS BANKING') ||
    upper.includes('COURTESY BANKING') ||
    upper === 'EB' ||
    upper.startsWith('EB:') ||
    upper.includes('PETTY CASH') ||
    ['3', '4', '5'].includes(idStr)
  );
}

export function determineServiceFlowType(
  servicesPerformed: string[] = [],
  shift: RunShiftSlot = 'AM',
  explicitFlowType?: RunServiceFlowType
): RunServiceFlowType {
  if (explicitFlowType) return explicitFlowType;

  const upperList = servicesPerformed.map((s) => String(s || '').toUpperCase().trim());
  const hasBanking = upperList.some((u) => isBankingServiceName(u));
  const hasAmpo = upperList.some(
    (u) => u.includes('AMPO') || u.includes('AMST') || u.includes('MORNING')
  );
  const hasPmpo = upperList.some(
    (u) =>
      u.includes('PMPO') ||
      u.includes('PARCEL') ||
      u.includes('LOCALMILE') ||
      u.includes('SHIPMATE')
  );

  if (hasBanking && !hasAmpo && !hasPmpo) {
    return 'BANKING';
  }
  if (shift === 'PM' || (hasPmpo && !hasAmpo)) {
    return 'PMPO';
  }
  return 'AMPO';
}

/**
 * Builds the 2-leg Pickup and Delivery/Dropoff endpoints for any service visit:
 * - AMPO: Pickup from Post Office -> Delivery to Customer Location
 * - PMPO: Pickup from Customer Location -> Dropoff to Post Office
 * - BANKING (EB/CB): Pickup from Customer Location -> Dropoff to Bank
 */
export function buildVisitPickupAndDropoffStops(
  visit: Partial<CustomerScheduledVisit>,
  customer?: Partial<Lead>
): {
  serviceFlowType: RunServiceFlowType;
  pickupStop: RunLocationEndpoint;
  dropoffStop: RunLocationEndpoint;
} {
  const shift: RunShiftSlot = visit.shift || 'AM';
  const serviceFlowType = determineServiceFlowType(
    visit.servicesPerformed || [],
    shift,
    visit.serviceFlowType
  );
  const customerTime = visit.scheduledTime || (shift === 'AM' ? '09:00' : '15:30');
  const companyName = visit.companyName || customer?.companyName || 'Customer Location';

  const customerAddress = visit.address ||
    (customer?.address
      ? {
          address1: customer.address.address1,
          street: customer.address.street || customer.street || '',
          city: customer.address.city || customer.city || '',
          state: customer.address.state || customer.state || '',
          zip: customer.address.zip || customer.zip || '',
          lat: customer.address.lat ?? customer.latitude,
          lng: customer.address.lng ?? customer.longitude,
        }
      : undefined);

  const suburbLabel =
    customerAddress?.city ||
    customer?.postalAddress?.city ||
    customer?.city ||
    visit.franchiseeName ||
    'Local';

  // Extract Post Office details from customer record or existing visit endpoints
  const rawPostal =
    customer?.postalAddress ||
    (Array.isArray((customer as any)?.postalAddresses)
      ? (customer as any).postalAddresses[0]
      : undefined);

  const postOfficeName =
    (visit.pickupStop?.locationType === 'post_office'
      ? visit.pickupStop.locationName
      : visit.dropoffStop?.locationType === 'post_office'
      ? visit.dropoffStop.locationName
      : undefined) ||
    customer?.partnerLocationName ||
    customer?.lpoName ||
    rawPostal?.partnerLocationName ||
    (rawPostal?.street && !rawPostal.street.toUpperCase().startsWith('PO BOX')
      ? rawPostal.street
      : undefined) ||
    `${suburbLabel} Post Office`;

  const poBoxDetails =
    visit.pickupStop?.poBoxDetails ||
    visit.dropoffStop?.poBoxDetails ||
    (rawPostal?.address1
      ? rawPostal.address1
      : rawPostal?.street?.toUpperCase().startsWith('PO BOX')
      ? rawPostal.street
      : undefined);

  const postOfficeAddress =
    (visit.pickupStop?.locationType === 'post_office'
      ? visit.pickupStop.address
      : visit.dropoffStop?.locationType === 'post_office'
      ? visit.dropoffStop.address
      : undefined) ||
    (rawPostal
      ? {
          address1: rawPostal.address1,
          street: rawPostal.street || postOfficeName,
          city: rawPostal.city || customerAddress?.city || '',
          state: rawPostal.state || customerAddress?.state || '',
          zip: rawPostal.zip || customerAddress?.zip || '',
          lat: rawPostal.lat,
          lng: rawPostal.lng,
        }
      : {
          street: postOfficeName,
          city: customerAddress?.city || '',
          state: customerAddress?.state || '',
          zip: customerAddress?.zip || '',
        });

  // Extract Bank details from customer record or existing visit endpoints
  const rawBankObj =
    typeof (customer as any)?.bankLocation === 'object' && (customer as any)?.bankLocation
      ? (customer as any).bankLocation
      : undefined;

  const bankName =
    (visit.dropoffStop?.locationType === 'bank'
      ? visit.dropoffStop.locationName
      : undefined) ||
    customer?.bankLocationName ||
    rawBankObj?.name ||
    (typeof (customer as any)?.bankLocation === 'string'
      ? (customer as any).bankLocation
      : undefined) ||
    `${suburbLabel} Bank Branch`;

  const bankAddress =
    (visit.dropoffStop?.locationType === 'bank'
      ? visit.dropoffStop.address
      : undefined) ||
    (rawBankObj
      ? {
          street: rawBankObj.address || bankName,
          city: rawBankObj.suburb || rawBankObj.city || customerAddress?.city || '',
          state: rawBankObj.state || customerAddress?.state || '',
          zip: rawBankObj.postcode || rawBankObj.zip || customerAddress?.zip || '',
          lat: rawBankObj.lat,
          lng: rawBankObj.lng,
        }
      : {
          street: bankName,
          city: customerAddress?.city || '',
          state: customerAddress?.state || '',
          zip: customerAddress?.zip || '',
        });

  if (serviceFlowType === 'AMPO') {
    // AMPO: Morning Post Office Pickup happens first in the morning (default 08:00 AM) before deliveries start
    const defaultMorningPoPickup =
      customerTime <= '08:15' ? addMinutesToTime24(customerTime, -30) : '08:00';
    const pickupTime =
      visit.pickupStop?.locationType === 'post_office' && visit.pickupStop?.scheduledTime
        ? visit.pickupStop.scheduledTime
        : defaultMorningPoPickup;
    const deliveryTime = customerTime;

    return {
      serviceFlowType: 'AMPO',
      pickupStop: {
        locationType: 'post_office',
        action: 'pickup',
        locationName: postOfficeName,
        poBoxDetails,
        address: postOfficeAddress,
        scheduledTime: pickupTime,
        notes: visit.pickupStop?.notes,
      },
      dropoffStop: {
        locationType: 'customer',
        action: 'delivery',
        locationName: companyName,
        address: customerAddress,
        scheduledTime: deliveryTime,
        notes: visit.dropoffStop?.notes || visit.accessNotes,
      },
    };
  }

  if (serviceFlowType === 'BANKING') {
    // EB / CB Banking: Pickup from Customer Location -> Dropoff to Bank
    const pickupTime = customerTime;
    const dropoffTime =
      visit.dropoffStop?.locationType === 'bank' && visit.dropoffStop?.scheduledTime
        ? visit.dropoffStop.scheduledTime
        : addMinutesToTime24(customerTime, 30);

    return {
      serviceFlowType: 'BANKING',
      pickupStop: {
        locationType: 'customer',
        action: 'pickup',
        locationName: companyName,
        address: customerAddress,
        scheduledTime: pickupTime,
        notes: visit.pickupStop?.notes || visit.accessNotes,
      },
      dropoffStop: {
        locationType: 'bank',
        action: 'dropoff',
        locationName: bankName,
        address: bankAddress,
        scheduledTime: dropoffTime,
        notes: visit.dropoffStop?.notes,
      },
    };
  }

  // PMPO / Parcel Pickup: Pickup from Customer Location -> Final Evening Dropoff at Post Office (default 16:30)
  const pickupTime = customerTime;
  const defaultEveningPoDropoff =
    customerTime >= '16:15' ? addMinutesToTime24(customerTime, 20) : '16:30';
  const dropoffTime =
    visit.dropoffStop?.locationType === 'post_office' && visit.dropoffStop?.scheduledTime
      ? visit.dropoffStop.scheduledTime
      : defaultEveningPoDropoff;

  return {
    serviceFlowType: 'PMPO',
    pickupStop: {
      locationType: 'customer',
      action: 'pickup',
      locationName: companyName,
      address: customerAddress,
      scheduledTime: pickupTime,
      notes: visit.pickupStop?.notes || visit.accessNotes,
    },
    dropoffStop: {
      locationType: 'post_office',
      action: 'dropoff',
      locationName: postOfficeName,
      poBoxDetails,
      address: postOfficeAddress,
      scheduledTime: dropoffTime,
      notes: visit.dropoffStop?.notes,
    },
  };
}

export interface ExpandServicesOptions {
  defaultAmTime?: string; // HH:mm, e.g. '09:00'
  defaultPmTime?: string; // HH:mm, e.g. '15:30'
  defaultBankingTime?: string; // HH:mm, e.g. '09:30'
  defaultStopDurationMinutes?: number;
  defaultOperatorId?: string;
  defaultOperatorName?: string;
}

/**
 * Expands a customer's subscribed services and frequencies into recurring AM, PM, and/or BANKING
 * `CustomerScheduledVisit` entries (each with explicit Pickup and Delivery/Dropoff stops) while
 * preserving any existing custom scheduledTime, operatorId, activeDays overrides, or accessNotes.
 */
export function expandCustomerServicesToVisits(
  customer: Partial<Lead> & { id: string; companyName: string },
  existingVisits: CustomerScheduledVisit[] = [],
  options: ExpandServicesOptions = {}
): CustomerScheduledVisit[] {
  const services = extractCustomerServicesForSchedule(customer);
  const existingForCustomer = existingVisits.filter(
    (v) => v.customerId === customer.id
  );

  // If the customer has no services on file yet, keep any manually created visits (ensuring pickup/dropoff stops)
  if (services.length === 0) {
    return existingForCustomer.map((v) => {
      const endpoints = buildVisitPickupAndDropoffStops(v, customer);
      return {
        ...v,
        serviceFlowType: endpoints.serviceFlowType,
        pickupStop: endpoints.pickupStop,
        dropoffStop: endpoints.dropoffStop,
      };
    });
  }

  type FlowBucketKey = 'AMPO' | 'PMPO' | 'BANKING';
  const flowBuckets: Record<
    FlowBucketKey,
    {
      shift: RunShiftSlot;
      serviceFlowType: RunServiceFlowType;
      servicesPerformed: Set<string>;
      activeDays: Set<RunDayOfWeek>;
      cadences: Set<RecurrenceCadence>;
      rawLabels: Set<string>;
    }
  > = {
    AMPO: {
      shift: 'AM',
      serviceFlowType: 'AMPO',
      servicesPerformed: new Set(),
      activeDays: new Set(),
      cadences: new Set(),
      rawLabels: new Set(),
    },
    PMPO: {
      shift: 'PM',
      serviceFlowType: 'PMPO',
      servicesPerformed: new Set(),
      activeDays: new Set(),
      cadences: new Set(),
      rawLabels: new Set(),
    },
    BANKING: {
      shift: 'AM',
      serviceFlowType: 'BANKING',
      servicesPerformed: new Set(),
      activeDays: new Set(),
      cadences: new Set(),
      rawLabels: new Set(),
    },
  };

  for (const svc of services) {
    const canonical = resolveCanonicalServiceIdentity(svc);
    const resolvedName = canonical.code || canonical.netsuiteItemName || svc.name;
    const resolvedId = canonical.itemId || svc.id;
    const shifts = classifyServiceShifts(resolvedName, resolvedId);
    if (!shifts || shifts.length === 0) continue;

    const parsedFreq = parseServiceFrequencyToDays(svc.frequency);

    if (isBankingServiceName(resolvedName, resolvedId)) {
      const bucket = flowBuckets.BANKING;
      bucket.servicesPerformed.add(resolvedName);
      parsedFreq.activeDays.forEach((d) => bucket.activeDays.add(d));
      bucket.cadences.add(parsedFreq.cadence);
      if (parsedFreq.rawLabel) {
        bucket.rawLabels.add(parsedFreq.rawLabel);
      }
      continue;
    }

    for (const shift of shifts) {
      const key: FlowBucketKey = shift === 'PM' ? 'PMPO' : 'AMPO';
      const bucket = flowBuckets[key];
      bucket.servicesPerformed.add(resolvedName);
      parsedFreq.activeDays.forEach((d) => bucket.activeDays.add(d));
      bucket.cadences.add(parsedFreq.cadence);
      if (parsedFreq.rawLabel) {
        bucket.rawLabels.add(parsedFreq.rawLabel);
      }
    }
  }

  const primaryContact = Array.isArray(customer.contacts)
    ? customer.contacts.find((c) => c.isPrimary) || customer.contacts[0]
    : undefined;

  const franchiseeId = String(
    customer.franchisee_id ||
      (customer as any).franchiseeId ||
      customer.franchisee ||
      'unassigned'
  ).trim();
  const franchiseeName = String(customer.franchisee || franchiseeId || 'Unassigned').trim();

  const addressObj = customer.address
    ? {
        address1: customer.address.address1,
        street: customer.address.street || customer.street || '',
        city: customer.address.city || customer.city || '',
        state: customer.address.state || customer.state || '',
        zip: customer.address.zip || customer.zip || '',
        lat: customer.address.lat ?? customer.latitude,
        lng: customer.address.lng ?? customer.longitude,
      }
    : customer.street || customer.city
    ? {
        street: customer.street || '',
        city: customer.city || '',
        state: customer.state || '',
        zip: customer.zip || '',
        lat: customer.latitude,
        lng: customer.longitude,
      }
    : undefined;

  const result: CustomerScheduledVisit[] = [];
  const nowIso = new Date().toISOString();
  const hasAmpoServices = flowBuckets.AMPO.servicesPerformed.size > 0;

  for (const flowKey of ['AMPO', 'BANKING', 'PMPO'] as FlowBucketKey[]) {
    const bucket = flowBuckets[flowKey];
    if (bucket.servicesPerformed.size === 0) continue;

    const shift = bucket.shift;
    const existingSlot =
      existingForCustomer.find((v) => v.serviceFlowType === flowKey) ||
      (flowKey === 'BANKING' && hasAmpoServices
        ? existingForCustomer.find((v) => v.id.endsWith('_BANKING'))
        : existingForCustomer.find((v) => v.shift === shift));

    const orderedDays = RUN_DAYS_OF_WEEK.filter((d) => bucket.activeDays.has(d));

    // Determine cadence priority: weekly > fortnightly > monthly > adhoc
    let cadence: RecurrenceCadence = 'weekly';
    if (orderedDays.length === 0 && bucket.cadences.has('adhoc')) {
      cadence = 'adhoc';
    } else if (bucket.cadences.has('weekly')) {
      cadence = 'weekly';
    } else if (bucket.cadences.has('fortnightly')) {
      cadence = 'fortnightly';
    } else if (bucket.cadences.has('monthly')) {
      cadence = 'monthly';
    } else if (bucket.cadences.has('adhoc')) {
      cadence = 'adhoc';
    }

    const defaultTime =
      flowKey === 'AMPO'
        ? options.defaultAmTime || '09:00'
        : flowKey === 'BANKING'
        ? options.defaultBankingTime || (hasAmpoServices ? '09:30' : options.defaultAmTime || '09:30')
        : options.defaultPmTime || '15:30';
    const scheduledTime = existingSlot?.scheduledTime || defaultTime;
    const duration =
      existingSlot?.estimatedDurationMinutes ||
      options.defaultStopDurationMinutes ||
      10;

    // Preserve user-customized activeDays if the user already configured this slot and it wasn't empty
    const activeDays =
      existingSlot && existingSlot.activeDays.length > 0 && cadence !== 'adhoc'
        ? existingSlot.activeDays
        : orderedDays;

    const visitIdSuffix =
      flowKey === 'BANKING' && hasAmpoServices ? 'BANKING' : shift;

    const draftVisit: CustomerScheduledVisit = {
      id: existingSlot?.id || `visit_${customer.id}_${visitIdSuffix}`,
      customerId: customer.id,
      customerEntityId: customer.customerEntityId || customer.entityId || customer.internalid,
      companyName: customer.companyName || 'Unknown Customer',
      franchiseeId,
      franchiseeName,
      shift: existingSlot?.shift || shift,
      serviceFlowType: flowKey,
      scheduledTime,
      timeWindowEnd: existingSlot?.timeWindowEnd || addMinutesToTime24(scheduledTime, duration),
      estimatedDurationMinutes: duration,
      activeDays,
      cadence: existingSlot?.cadence || cadence,
      servicesPerformed: Array.from(bucket.servicesPerformed),
      sourceFrequencyLabels: Array.from(bucket.rawLabels),
      pickupStop: existingSlot?.pickupStop,
      dropoffStop: existingSlot?.dropoffStop,
      operatorId: existingSlot?.operatorId ?? options.defaultOperatorId,
      operatorName: existingSlot?.operatorName ?? options.defaultOperatorName,
      address: addressObj || existingSlot?.address,
      contactName:
        existingSlot?.contactName ||
        primaryContact?.name ||
        [primaryContact?.firstName, primaryContact?.lastName].filter(Boolean).join(' ') ||
        undefined,
      contactPhone:
        existingSlot?.contactPhone ||
        primaryContact?.phone ||
        customer.customerPhone ||
        undefined,
      accessNotes:
        existingSlot?.accessNotes ?? customer.runSchedule?.accessNotes ?? undefined,
      sequenceOrder: existingSlot?.sequenceOrder,
      isActive: existingSlot?.isActive ?? true,
      updatedAt: existingSlot?.updatedAt || nowIso,
      updatedBy: existingSlot?.updatedBy,
    };

    const endpoints = buildVisitPickupAndDropoffStops(draftVisit, customer);
    draftVisit.serviceFlowType = endpoints.serviceFlowType;
    draftVisit.pickupStop = endpoints.pickupStop;
    draftVisit.dropoffStop = endpoints.dropoffStop;

    result.push(draftVisit);
  }

  return result;
}

export interface DailyRunFilterOptions {
  shift?: RunShiftSlot | 'ALL';
  operatorId?: string | 'ALL';
  searchQuery?: string;
  includeInactive?: boolean;
  dateStr?: string; // YYYY-MM-DD for matching DailyRunException
  expandLegStops?: boolean; // When true, expands each visit into its chronological Pickup Stop and Delivery/Dropoff Stop
}

export interface DailyRunStopItem extends CustomerScheduledVisit {
  stopNumber: number;
  effectiveTime: string;
  effectiveShift: RunShiftSlot;
  effectiveOperatorId?: string;
  effectiveOperatorName?: string;
  exception?: DailyRunException;
  isSkippedToday?: boolean;
  isAdhocToday?: boolean;
  isOnCallVisit?: boolean;
  /** When expanded into route leg stops, indicates whether this stop is a Pickup, Delivery, or Dropoff */
  stopRole?: 'pickup' | 'delivery' | 'dropoff' | 'combined';
  stopLocationType?: RunStopLocationType;
  stopLocationName?: string;
  stopAddress?: CustomerScheduledVisit['address'];
  stopPoBoxDetails?: string;
  relatedCompanyNames?: string[];
  relatedVisitIds?: string[];
  parentVisitId?: string;
}

function getFacilityGroupingKey(
  leg: RunLocationEndpoint,
  shift: RunShiftSlot,
  operatorId?: string
): string {
  const cleanName = (leg.locationName || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
  const cleanCity = (leg.address?.city || '').trim().toLowerCase();
  const cleanZip = (leg.address?.zip || '').trim().toLowerCase();
  const addrIdentity = cleanName || `${cleanCity}_${cleanZip}` || 'default_facility';
  return [
    leg.locationType,
    leg.action,
    addrIdentity,
    shift,
    operatorId || '',
  ].join('|');
}

/**
 * Compiles the chronological run schedule for a specific day of the week (`Mon`–`Fri`),
 * ordering all active customer visits by their usual `scheduledTime` (and `sequenceOrder` tie-breaker).
 *
 * Real-world MailPlus Run Workflow:
 * - Morning (`AM`): All Post Office pickups happen first thing in the morning (grouped by Post Office address,
 *   e.g. if the operator visits 1 or 2 Post Offices in the morning). Once all mail is collected from the
 *   Post Office(s), the operator goes and delivers to all morning customers in chronological order.
 * - Afternoon/Evening (`PM`): The operator picks up outgoing mail/parcels from all afternoon customers first,
 *   and at the very end of the evening run, drops everything off at the Post Office all at once.
 */
export function buildDailyRunSchedule(
  visits: CustomerScheduledVisit[],
  dayOfWeek: RunDayOfWeek,
  filters: DailyRunFilterOptions = {},
  exceptions: DailyRunException[] = []
): DailyRunStopItem[] {
  const {
    shift = 'ALL',
    operatorId = 'ALL',
    searchQuery = '',
    includeInactive = false,
    dateStr,
    expandLegStops = false,
  } = filters;

  const dayExceptions = dateStr
    ? exceptions.filter((ex) => ex.date === dateStr)
    : [];
  const exceptionByVisitId = new Map<string, DailyRunException>();
  for (const ex of dayExceptions) {
    exceptionByVisitId.set(ex.visitId, ex);
  }

  const queryLower = searchQuery.trim().toLowerCase();

  const matching = visits.filter((visit) => {
    if (!includeInactive && !visit.isActive) return false;

    const ex = exceptionByVisitId.get(visit.id);
    const isExtraAdhocToday = ex?.type === 'extra_adhoc';
    const isActiveOnDay =
      visit.activeDays.includes(dayOfWeek) || isExtraAdhocToday;

    if (!isActiveOnDay) return false;

    const effectiveShift = ex?.overrideShift || visit.shift;
    if (shift !== 'ALL' && effectiveShift !== shift) return false;

    const effectiveOperatorId = ex?.overrideOperatorId ?? visit.operatorId;
    if (operatorId !== 'ALL') {
      if (operatorId === 'UNASSIGNED') {
        if (effectiveOperatorId) return false;
      } else if (effectiveOperatorId !== operatorId) {
        return false;
      }
    }

    if (queryLower) {
      const endpoints = buildVisitPickupAndDropoffStops(visit);
      const haystack = [
        visit.companyName,
        visit.customerEntityId,
        visit.address?.street,
        visit.address?.city,
        visit.address?.zip,
        visit.operatorName,
        visit.accessNotes,
        endpoints.pickupStop.locationName,
        endpoints.dropoffStop.locationName,
        endpoints.pickupStop.poBoxDetails,
        ...(visit.servicesPerformed || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(queryLower)) return false;
    }

    return true;
  });

  // Sort chronologically by shift (AM before PM), then effectiveTime, then sequenceOrder, then companyName
  const sorted = [...matching].sort((a, b) => {
    const exA = exceptionByVisitId.get(a.id);
    const exB = exceptionByVisitId.get(b.id);
    const shiftA = exA?.overrideShift || a.shift;
    const shiftB = exB?.overrideShift || b.shift;
    if (shiftA !== shiftB) {
      return shiftA === 'AM' ? -1 : 1;
    }

    const timeA = exA?.overrideTime || a.scheduledTime || '09:00';
    const timeB = exB?.overrideTime || b.scheduledTime || '09:00';

    if (timeA !== timeB) {
      return timeA.localeCompare(timeB);
    }

    const seqA = a.sequenceOrder ?? 9999;
    const seqB = b.sequenceOrder ?? 9999;
    if (seqA !== seqB) {
      return seqA - seqB;
    }

    return (a.companyName || '').localeCompare(b.companyName || '');
  });

  const baseStopItems: DailyRunStopItem[] = sorted.map((visit, index) => {
    const ex = exceptionByVisitId.get(visit.id);
    const effectiveTime = ex?.overrideTime || visit.scheduledTime;
    const effectiveShift = ex?.overrideShift || visit.shift;
    const effectiveOperatorId = ex?.overrideOperatorId ?? visit.operatorId;
    const effectiveOperatorName = ex?.overrideOperatorName ?? visit.operatorName;

    const endpoints = buildVisitPickupAndDropoffStops({
      ...visit,
      scheduledTime: effectiveTime,
      shift: effectiveShift,
    });

    const isAdhocToday = ex?.type === 'extra_adhoc';
    const isOnCallVisit =
      visit.cadence === 'adhoc' ||
      (visit.sourceFrequencyLabels || []).some((lbl) => {
        const l = String(lbl).toLowerCase();
        return (
          l.includes('adhoc') ||
          l.includes('ad-hoc') ||
          l.includes('on call') ||
          l.includes('on-call') ||
          l.includes('as required')
        );
      });

    return {
      ...visit,
      serviceFlowType: endpoints.serviceFlowType,
      pickupStop: endpoints.pickupStop,
      dropoffStop: endpoints.dropoffStop,
      stopNumber: index + 1,
      effectiveTime,
      effectiveShift,
      effectiveOperatorId,
      effectiveOperatorName,
      exception: ex,
      isSkippedToday: ex?.type === 'skip',
      isAdhocToday,
      isOnCallVisit,
      stopRole: 'combined',
      stopLocationType: 'customer',
      stopLocationName: visit.companyName,
      stopAddress: visit.address,
      relatedVisitIds: [visit.id],
      parentVisitId: visit.id,
    };
  });

  // Determine earliest Morning (AM) customer delivery time and latest Afternoon (PM) customer pickup time
  const activeAmItems = baseStopItems.filter(
    (s) => !s.isSkippedToday && s.effectiveShift === 'AM'
  );
  const activePmItems = baseStopItems.filter(
    (s) => !s.isSkippedToday && s.effectiveShift === 'PM'
  );

  const earliestAmCustomerTime =
    activeAmItems.length > 0
      ? activeAmItems.reduce(
          (min, s) => (s.effectiveTime < min ? s.effectiveTime : min),
          activeAmItems[0].effectiveTime
        )
      : '09:00';

  const latestPmCustomerTime =
    activePmItems.length > 0
      ? activePmItems.reduce(
          (max, s) => (s.effectiveTime > max ? s.effectiveTime : max),
          activePmItems[0].effectiveTime
        )
      : '16:00';

  // Consolidate shared Post Office and Bank stops by location/address (without splitting by individual customer time):
  // - Morning Post Office Pickups happen FIRST at the start of the Morning Run (before earliestAmCustomerTime).
  // - Evening Post Office Dropoffs happen LAST at the end of the Afternoon Run (after latestPmCustomerTime).
  const consolidatedHubMap = new Map<string, DailyRunStopItem>();
  const morningPoHubKeys: string[] = [];
  const eveningPoHubKeys: string[] = [];

  for (const item of baseStopItems) {
    if (item.isSkippedToday) continue;
    const pickup = item.pickupStop!;
    const dropoff = item.dropoffStop!;

    const registerSharedFacility = (
      leg: RunLocationEndpoint,
      legSuffix: 'PICKUP' | 'DROPOFF'
    ) => {
      if (leg.locationType !== 'post_office' && leg.locationType !== 'bank') {
        return;
      }

      const facilityKey = getFacilityGroupingKey(
        leg,
        item.effectiveShift,
        item.effectiveOperatorId
      );
      const existingHub = consolidatedHubMap.get(facilityKey);

      if (existingHub) {
        if (
          item.companyName &&
          !(existingHub.relatedCompanyNames || []).includes(item.companyName)
        ) {
          existingHub.relatedCompanyNames = [
            ...(existingHub.relatedCompanyNames || []),
            item.companyName,
          ];
        }
        if (!(existingHub.relatedVisitIds || []).includes(item.id)) {
          existingHub.relatedVisitIds = [
            ...(existingHub.relatedVisitIds || []),
            item.id,
          ];
        }
        if (leg.poBoxDetails) {
          const prevPo = existingHub.stopPoBoxDetails || '';
          if (!prevPo.includes(leg.poBoxDetails)) {
            existingHub.stopPoBoxDetails = prevPo
              ? `${prevPo}, ${leg.poBoxDetails}`
              : leg.poBoxDetails;
          }
        }
        // For Morning PO Pickups, keep the earliest configured pickup time; for Evening/Bank Dropoffs, keep the latest
        const candidateTime = leg.scheduledTime || item.effectiveTime;
        if (leg.action === 'pickup') {
          if (candidateTime < existingHub.effectiveTime) {
            existingHub.effectiveTime = candidateTime;
            existingHub.scheduledTime = candidateTime;
          }
        } else {
          if (candidateTime > existingHub.effectiveTime) {
            existingHub.effectiveTime = candidateTime;
            existingHub.scheduledTime = candidateTime;
          }
        }
        return;
      }

      const initialTime = leg.scheduledTime || item.effectiveTime;
      const hubStop: DailyRunStopItem = {
        ...item,
        id: `${item.id}_${legSuffix}`,
        parentVisitId: item.id,
        companyName: leg.locationName,
        effectiveTime: initialTime,
        scheduledTime: initialTime,
        stopRole: leg.action,
        stopLocationType: leg.locationType,
        stopLocationName: leg.locationName,
        stopAddress: leg.address || item.address,
        address: leg.address || item.address,
        stopPoBoxDetails: leg.poBoxDetails,
        relatedCompanyNames: [item.companyName],
        relatedVisitIds: [item.id],
      };

      consolidatedHubMap.set(facilityKey, hubStop);
      if (leg.locationType === 'post_office' && leg.action === 'pickup') {
        morningPoHubKeys.push(facilityKey);
      } else if (leg.locationType === 'post_office' && leg.action === 'dropoff') {
        eveningPoHubKeys.push(facilityKey);
      }
    };

    registerSharedFacility(pickup, 'PICKUP');
    registerSharedFacility(dropoff, 'DROPOFF');
  }

  // Finalize Morning Post Office Pickup times so all PO pickups happen in the morning BEFORE deliveries start
  const usedMorningPoTimes = new Set<string>();
  for (let i = 0; i < morningPoHubKeys.length; i++) {
    const hub = consolidatedHubMap.get(morningPoHubKeys[i]);
    if (!hub) continue;
    const latestAllowedPoTime = addMinutesToTime24(earliestAmCustomerTime, -15);
    let poTime =
      hub.effectiveTime < earliestAmCustomerTime
        ? hub.effectiveTime
        : addMinutesToTime24(earliestAmCustomerTime, -30);

    // If operator visits 2+ Post Offices in the morning, stagger them by 15 mins if they share the exact same time
    while (usedMorningPoTimes.has(poTime) && poTime < latestAllowedPoTime) {
      poTime = addMinutesToTime24(poTime, 15);
    }
    if (poTime >= earliestAmCustomerTime) {
      poTime = latestAllowedPoTime;
    }
    usedMorningPoTimes.add(poTime);
    hub.effectiveTime = poTime;
    hub.scheduledTime = poTime;
  }

  // Finalize Evening Post Office Dropoff times so the final dropoff happens all at once AFTER all afternoon customer pickups
  const usedEveningPoTimes = new Set<string>();
  for (let i = 0; i < eveningPoHubKeys.length; i++) {
    const hub = consolidatedHubMap.get(eveningPoHubKeys[i]);
    if (!hub) continue;
    const earliestAllowedDropoff = addMinutesToTime24(latestPmCustomerTime, 20);
    let poDropTime =
      hub.effectiveTime > latestPmCustomerTime
        ? hub.effectiveTime
        : earliestAllowedDropoff > '16:30'
        ? earliestAllowedDropoff
        : '16:30';

    while (usedEveningPoTimes.has(poDropTime)) {
      poDropTime = addMinutesToTime24(poDropTime, 15);
    }
    usedEveningPoTimes.add(poDropTime);
    hub.effectiveTime = poDropTime;
    hub.scheduledTime = poDropTime;
  }

  // Sync the consolidated Post Office / Bank times back onto each customer's pickupStop / dropoffStop
  for (const item of baseStopItems) {
    if (item.isSkippedToday) continue;
    if (
      item.pickupStop &&
      (item.pickupStop.locationType === 'post_office' ||
        item.pickupStop.locationType === 'bank')
    ) {
      const key = getFacilityGroupingKey(
        item.pickupStop,
        item.effectiveShift,
        item.effectiveOperatorId
      );
      const hub = consolidatedHubMap.get(key);
      if (hub) {
        item.pickupStop = {
          ...item.pickupStop,
          scheduledTime: hub.effectiveTime,
        };
      }
    }
    if (
      item.dropoffStop &&
      (item.dropoffStop.locationType === 'post_office' ||
        item.dropoffStop.locationType === 'bank')
    ) {
      const key = getFacilityGroupingKey(
        item.dropoffStop,
        item.effectiveShift,
        item.effectiveOperatorId
      );
      const hub = consolidatedHubMap.get(key);
      if (hub) {
        item.dropoffStop = {
          ...item.dropoffStop,
          scheduledTime: hub.effectiveTime,
        };
      }
    }
  }

  if (!expandLegStops) {
    return baseStopItems;
  }

  // Build the expanded physical route legs:
  // - Each consolidated Post Office or Bank stop appears ONCE per shift/location
  // - Each Customer stop appears at its customer visit time
  const expandedLegs: DailyRunStopItem[] = [];
  const emittedHubKeys = new Set<string>();

  for (const item of baseStopItems) {
    const pickup = item.pickupStop!;
    const dropoff = item.dropoffStop!;

    const emitLegStop = (
      leg: RunLocationEndpoint,
      legSuffix: 'PICKUP' | 'DROPOFF'
    ) => {
      const isSharedFacility =
        leg.locationType === 'post_office' || leg.locationType === 'bank';

      if (isSharedFacility && !item.isSkippedToday) {
        const facilityKey = getFacilityGroupingKey(
          leg,
          item.effectiveShift,
          item.effectiveOperatorId
        );
        if (emittedHubKeys.has(facilityKey)) {
          return;
        }
        const hubStop = consolidatedHubMap.get(facilityKey);
        if (hubStop) {
          emittedHubKeys.add(facilityKey);
          expandedLegs.push(hubStop);
        }
        return;
      }

      const legTime = leg.scheduledTime || item.effectiveTime;
      expandedLegs.push({
        ...item,
        id: `${item.id}_${legSuffix}`,
        parentVisitId: item.id,
        companyName:
          leg.locationType === 'customer' ? item.companyName : leg.locationName,
        effectiveTime: legTime,
        scheduledTime: legTime,
        stopRole: leg.action,
        stopLocationType: leg.locationType,
        stopLocationName: leg.locationName,
        stopAddress: leg.address || item.address,
        address: leg.address || item.address,
        stopPoBoxDetails: leg.poBoxDetails,
        relatedCompanyNames: [item.companyName],
        relatedVisitIds: [item.id],
      });
    };

    emitLegStop(pickup, 'PICKUP');
    emitLegStop(dropoff, 'DROPOFF');
  }

  expandedLegs.sort((a, b) => {
    // 1. AM shift always before PM shift
    if (a.effectiveShift !== b.effectiveShift) {
      return a.effectiveShift === 'AM' ? -1 : 1;
    }

    // 2. Within AM shift: All Post Office Pickups happen FIRST in the morning before customer deliveries start
    if (a.effectiveShift === 'AM') {
      const aIsMorningPoPickup =
        a.stopLocationType === 'post_office' && a.stopRole === 'pickup';
      const bIsMorningPoPickup =
        b.stopLocationType === 'post_office' && b.stopRole === 'pickup';
      if (aIsMorningPoPickup !== bIsMorningPoPickup) {
        return aIsMorningPoPickup ? -1 : 1;
      }
    }

    // 3. Within PM shift: All Final Post Office Dropoffs happen LAST in the evening after all customer pickups
    if (a.effectiveShift === 'PM') {
      const aIsEveningPoDropoff =
        a.stopLocationType === 'post_office' && a.stopRole === 'dropoff';
      const bIsEveningPoDropoff =
        b.stopLocationType === 'post_office' && b.stopRole === 'dropoff';
      if (aIsEveningPoDropoff !== bIsEveningPoDropoff) {
        return aIsEveningPoDropoff ? 1 : -1;
      }
    }

    // 4. Chronological time order
    if (a.effectiveTime !== b.effectiveTime) {
      return a.effectiveTime.localeCompare(b.effectiveTime);
    }

    // 5. Pickup before delivery/dropoff at the exact same timestamp
    const rolePriority = (r?: string) =>
      r === 'pickup' ? 0 : r === 'delivery' ? 1 : 2;
    if (rolePriority(a.stopRole) !== rolePriority(b.stopRole)) {
      return rolePriority(a.stopRole) - rolePriority(b.stopRole);
    }
    return (a.companyName || '').localeCompare(b.companyName || '');
  });

  return expandedLegs.map((stop, idx) => ({
    ...stop,
    stopNumber: idx + 1,
  }));
}

/**
 * Compiles all On-Call / Ad-Hoc customer visit candidates for a franchisee, combining:
 * 1. Saved visits that have `cadence === 'adhoc'`, `activeDays.length === 0`, or ad-hoc service labels.
 * 2. Signed customers with `Adhoc` / `On-Call` services who aren't yet in `existingVisits`.
 */
export function buildOnCallCandidateVisits(
  customers: Array<Partial<Lead> & { id: string; companyName: string }>,
  existingVisits: CustomerScheduledVisit[]
): CustomerScheduledVisit[] {
  const resultByKey = new Map<string, CustomerScheduledVisit>();

  const customerById = new Map(customers.map((c) => [c.id, c]));

  // 1. Include existing visits that are adhoc or have no recurring days or have adhoc source frequency labels
  for (const v of existingVisits) {
    if (!v.isActive) continue;
    const hasAdhocLabel = (v.sourceFrequencyLabels || []).some((lbl) => {
      const l = String(lbl).toLowerCase();
      return (
        l.includes('adhoc') ||
        l.includes('ad-hoc') ||
        l.includes('on call') ||
        l.includes('on-call') ||
        l.includes('as required')
      );
    });
    if (v.cadence === 'adhoc' || v.activeDays.length === 0 || hasAdhocLabel) {
      const cust = customerById.get(v.customerId);
      const endpoints = buildVisitPickupAndDropoffStops(v, cust);
      const key = `${v.customerId}_${endpoints.serviceFlowType || v.shift}`;
      resultByKey.set(key, {
        ...v,
        serviceFlowType: endpoints.serviceFlowType,
        pickupStop: endpoints.pickupStop,
        dropoffStop: endpoints.dropoffStop,
      });
    }
  }

  // 2. Check all signed customers for Ad-Hoc services not yet represented
  for (const cust of customers) {
    const services = extractCustomerServicesForSchedule(cust);
    const adhocServices = services.filter(
      (s) => parseServiceFrequencyToDays(s.frequency).cadence === 'adhoc'
    );
    if (adhocServices.length === 0) continue;

    const expanded = expandCustomerServicesToVisits(
      { ...cust, services: adhocServices as any },
      existingVisits
    );
    for (const exp of expanded) {
      const key = `${exp.customerId}_${exp.serviceFlowType || exp.shift}`;
      if (!resultByKey.has(key)) {
        resultByKey.set(key, {
          ...exp,
          cadence: 'adhoc',
          activeDays: [],
        });
      }
    }
  }

  return Array.from(resultByKey.values()).sort((a, b) =>
    (a.companyName || '').localeCompare(b.companyName || '')
  );
}

/**
 * Compares signed customers and their active services against the currently saved
 * run schedule visits to identify unscheduled customers, missing AM/PM shifts, or
 * service frequency changes.
 */
export function detectCustomerScheduleDrift(
  customers: Array<Partial<Lead> & { id: string; companyName: string }>,
  existingVisits: CustomerScheduledVisit[]
): CustomerScheduleDriftItem[] {
  const driftItems: CustomerScheduleDriftItem[] = [];

  for (const customer of customers) {
    const expected = expandCustomerServicesToVisits(customer, []);
    if (expected.length === 0) continue;

    const currentForCustomer = existingVisits.filter(
      (v) => v.customerId === customer.id
    );

    const franchiseeId = String(
      customer.franchisee_id ||
        (customer as any).franchiseeId ||
        customer.franchisee ||
        'unassigned'
    ).trim();
    const franchiseeName = String(customer.franchisee || franchiseeId || 'Unassigned').trim();

    if (currentForCustomer.length === 0) {
      driftItems.push({
        customerId: customer.id,
        customerEntityId: customer.customerEntityId || customer.entityId,
        companyName: customer.companyName,
        franchiseeId,
        franchiseeName,
        driftType: 'unscheduled_customer',
        description: `Signed customer has ${expected
          .map((e) => `${e.shift} (${e.servicesPerformed.join(', ')})`)
          .join(' & ')} services but is not on the run schedule yet.`,
        expectedVisits: expected,
        existingVisits: [],
      });
      continue;
    }

    // Check if an expected AM or PM shift is missing
    const missingShifts = expected.filter(
      (exp) => !currentForCustomer.some((cur) => cur.shift === exp.shift)
    );
    if (missingShifts.length > 0) {
      driftItems.push({
        customerId: customer.id,
        customerEntityId: customer.customerEntityId || customer.entityId,
        companyName: customer.companyName,
        franchiseeId,
        franchiseeName,
        driftType: 'missing_shift',
        description: `Missing ${missingShifts
          .map((m) => `${m.shift} visit (${m.servicesPerformed.join(', ')})`)
          .join(', ')} in run schedule.`,
        expectedVisits: expected,
        existingVisits: currentForCustomer,
      });
      continue;
    }

    // Check if service frequency days or servicesPerformed changed
    let hasFrequencyMismatch = false;
    const mismatchReasons: string[] = [];

    for (const exp of expected) {
      const cur = currentForCustomer.find((c) => c.shift === exp.shift);
      if (!cur) continue;

      const expDaysKey = [...exp.activeDays].sort().join(',');
      const curDaysKey = [...cur.activeDays].sort().join(',');
      if (exp.cadence !== 'adhoc' && expDaysKey !== curDaysKey) {
        hasFrequencyMismatch = true;
        mismatchReasons.push(
          `${exp.shift} service frequency (${exp.activeDays.join(', ') || 'Adhoc'}) differs from scheduled days (${cur.activeDays.join(', ') || 'None'})`
        );
      }
    }

    if (hasFrequencyMismatch) {
      driftItems.push({
        customerId: customer.id,
        customerEntityId: customer.customerEntityId || customer.entityId,
        companyName: customer.companyName,
        franchiseeId,
        franchiseeName,
        driftType: 'frequency_mismatch',
        description: mismatchReasons.join('; '),
        expectedVisits: expected,
        existingVisits: currentForCustomer,
      });
    }
  }

  return driftItems;
}
