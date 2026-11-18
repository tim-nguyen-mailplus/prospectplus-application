import { format, isValid, parseISO } from 'date-fns';

export type NetSuite1900Operation = 'quoteCustomer' | 'signCustomer' | 'signCustomerSCF';

export const AM_SALES_REP_ID_MAP: Record<string, string> = {
  'Kerina Helliwell': '696160',
  'Lee Russell': '668711',
  'Luke Forbes': '653718',
  'Ankith Ravindran': '409635',
};

export interface NetSuite1900ServiceInput {
  name?: string;
  service?: string;
  rate?: number | string;
  price?: number | string;
  frequency?: string[] | string;
  freq?: string[] | string;
}

export interface NetSuite1900ServicePayload {
  id: string;
  name: string;
  price: string;
  freq: string;
}

export interface CatalogServiceLike {
  id?: string | number;
  internalId?: string | number;
  code?: string;
  name?: string;
  label?: string;
  netsuiteItemName?: string;
  itemName?: string;
}

const DAYS_OF_WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const;

/**
 * Encodes a service frequency (day array, comma-separated string, or 'Adhoc')
 * into NetSuite Scriptlet 1900's 6-slot binary flag format: `Mon,Tue,Wed,Thu,Fri,Adhoc`.
 */
export function formatFrequencyForNetSuite1900(frequency: string[] | string | undefined | null): string {
  if (!frequency) return '0,0,0,0,0,0';

  if (typeof frequency === 'string') {
    const trimmed = frequency.trim();
    if (!trimmed) return '0,0,0,0,0,0';
    if (trimmed.toLowerCase() === 'adhoc') return '0,0,0,0,0,1';
    // Already formatted as 6 comma-separated 0/1 flags
    if (/^[01](,[01]){5}$/.test(trimmed)) return trimmed;

    const parts = trimmed
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const boolArr = DAYS_OF_WEEK.map((d) =>
      parts.some((p) => p === d.toLowerCase() || p.startsWith(d.toLowerCase())) ? '1' : '0'
    );
    return [...boolArr, '0'].join(',');
  }

  if (Array.isArray(frequency)) {
    const normalized = frequency.map((f) => String(f).trim().toLowerCase());
    if (normalized.includes('adhoc')) return '0,0,0,0,0,1';
    const boolArr = DAYS_OF_WEEK.map((d) =>
      normalized.some((f) => f === d.toLowerCase() || f.startsWith(d.toLowerCase())) ? '1' : '0'
    );
    return [...boolArr, '0'].join(',');
  }

  return '0,0,0,0,0,0';
}

/**
 * Formats an ISO date string, Date object, or existing DD/MM/YYYY string
 * into `dd/MM/yyyy` as expected by NetSuite API 1900 `commDate`.
 */
export function formatCommDateForNetSuite1900(dateInput?: string | Date | null): string {
  if (!dateInput) return '';
  if (typeof dateInput === 'string') {
    const trimmed = dateInput.trim();
    if (!trimmed) return '';
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(trimmed)) return trimmed;
    const parsed = parseISO(trimmed);
    if (isValid(parsed)) return format(parsed, 'dd/MM/yyyy');
    const fallback = new Date(trimmed);
    return isValid(fallback) ? format(fallback, 'dd/MM/yyyy') : '';
  }
  return isValid(dateInput) ? format(dateInput, 'dd/MM/yyyy') : '';
}

/**
 * Resolves a stored service selection to the NetSuite API 1900 service item shape.
 */
export function resolveNetSuiteServiceItem(
  service: NetSuite1900ServiceInput,
  catalogServices: CatalogServiceLike[] = []
): NetSuite1900ServicePayload {
  const serviceName = String(service.name || service.service || '').trim();
  const lowerName = serviceName.toLowerCase();

  const matching = catalogServices.find((cs) => {
    const candidates = [cs.label, cs.code, cs.name, cs.netsuiteItemName, cs.itemName]
      .filter(Boolean)
      .map((v) => String(v).trim().toLowerCase());
    if (candidates.includes(lowerName)) return true;

    if (lowerName === 'additional lpo bag') {
      return (
        candidates.includes('additional mail bag') ||
        String(cs.code || '').trim() === '10910'
      );
    }
    return false;
  });

  const resolvedId = matching
    ? String(matching.internalId ?? matching.id ?? '').trim()
    : '';

  const rawRate = service.price ?? service.rate ?? 0;
  const parsedRate = Number(rawRate);
  const priceStr = Number.isFinite(parsedRate) ? String(parsedRate) : '0';

  const freqStr = formatFrequencyForNetSuite1900(service.freq ?? service.frequency);

  return {
    id: resolvedId,
    name: serviceName,
    price: priceStr,
    freq: freqStr,
  };
}

/**
 * Sanitizes a contact ID to numeric-only as required by NetSuite API 1900.
 */
export function sanitizeNumericContactId(contactId?: string | number | null): string {
  const raw = String(contactId ?? '').trim();
  return /^\d+$/.test(raw) ? raw : '';
}

export interface BuildNetSuite1900Params {
  operation: NetSuite1900Operation;
  customerId?: string;
  contactId?: string;
  salesRecordId?: string;
  salesRepId?: string;
  accountManagerId?: string;
  accountManagerName?: string;
  userEmail?: string;
  commDate?: string;
  createShipMateAccount?: boolean;
  services?: NetSuite1900ServicePayload[];
  comRegId?: string;
}

/**
 * Builds the `requestData` JSON object expected by NetSuite Scriptlet 1900.
 */
export function buildNetSuite1900RequestData(params: BuildNetSuite1900Params): Record<string, any> {
  const userEmail = String(params.userEmail || '').trim();

  if (params.operation === 'signCustomerSCF') {
    return {
      operation: 'signCustomerSCF',
      requestParams: {
        comRegId: String(params.comRegId || '').trim(),
        ...(userEmail ? { userEmail } : {}),
      },
    };
  }

  const amName = String(params.accountManagerName || '').trim();
  const resolvedId =
    (amName && AM_SALES_REP_ID_MAP[amName]) ||
    String(params.accountManagerId || params.salesRepId || '').trim();

  return {
    operation: params.operation,
    requestParams: {
      customerId: String(params.customerId || '').trim(),
      contactId: sanitizeNumericContactId(params.contactId),
      salesRecordId: String(params.salesRecordId || '').trim(),
      salesRepId: resolvedId,
      accountManagerId: resolvedId,
      accountManagerName: amName,
      ...(userEmail ? { userEmail } : {}),
      commDate: String(params.commDate || '').trim(),
      createShipMateAccount: params.createShipMateAccount || undefined,
      services: params.services || [],
      dateArray: [],
    },
  };
}
