import { UserProfile } from '@/lib/types';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { hasFranchiseeCustomerInvoicingAccess, isFranchiseeRole } from '@/lib/lead-permissions';

export type CatalogItemType = 'service' | 'extra';

export interface ServiceCatalogItem {
  itemId: string;
  itemName: string;
  code?: string;
  netsuiteItemId?: string;
  netsuiteItemName?: string;
  defaultRate: number;
  category: 'Postal' | 'Parcels' | 'Ancillary' | 'Custom' | 'Banking' | 'Hand to Hand & Delivery' | 'Bundled Packages' | 'Extras' | 'Services' | string;
  itemType: CatalogItemType;
  isFixedRate?: boolean; // If true, user cannot alter this price
  defaultFrequency?: string; // e.g. 'Mon,Tue,Wed,Thu,Fri' or 'Adhoc'
  description?: string;
  gstApplicable?: 'Yes' | 'No' | boolean;
  partnerCommissionAccount?: string;
  partnerCommissionModel?: string;
  partnerCommissionRate?: number | string;
}

export const STANDARD_NETSUITE_SERVICES: ServiceCatalogItem[] = [
  // --- Core Services ---
  { 
    itemId: '501', 
    code: 'AMPO',
    itemName: 'Pick up and Delivery from PO', 
    netsuiteItemId: '501',
    netsuiteItemName: 'Pick up and Delivery from PO',
    defaultRate: 12.50, 
    category: 'Postal', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AM Mail Pickup from Post Office' 
  },
  { 
    itemId: '60', 
    code: 'AMPO 2',
    itemName: 'Pick up and Delivery from PO 2', 
    netsuiteItemId: '60',
    netsuiteItemName: 'Pick up and Delivery from PO 2',
    defaultRate: 12.50, 
    category: 'Postal', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AM Mail Pickup from Post Office 2' 
  },
  { 
    itemId: '138', 
    code: 'AMStreet',
    itemName: 'Pickup and Delivery of Street Addressed Mail', 
    netsuiteItemId: '138',
    netsuiteItemName: 'Pickup and Delivery of Street Addressed Mail',
    defaultRate: 12.50, 
    category: 'Postal', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Pickup and Delivery of Street Addressed Mail' 
  },
  { 
    itemId: '502', 
    code: 'PMPO',
    itemName: 'Pick up and Lodge at PO', 
    netsuiteItemId: '502',
    netsuiteItemName: 'Pick up and Lodge at PO',
    defaultRate: 8.00, 
    category: 'Postal', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'PM Mail Lodgement to Post Office' 
  },
  { 
    itemId: '61', 
    code: 'PMPO 2',
    itemName: 'Pick up and Lodge at PO 2', 
    netsuiteItemId: '61',
    netsuiteItemName: 'Pick up and Lodge at PO 2',
    defaultRate: 8.00, 
    category: 'Postal', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'PM Mail Lodgement to Post Office 2' 
  },
  { 
    itemId: '503', 
    code: 'DX Service',
    itemName: 'DX Service', 
    netsuiteItemId: '503',
    netsuiteItemName: 'DX Service',
    defaultRate: 10.00, 
    category: 'Postal', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Document Exchange Pickup/Delivery' 
  },
  // --- Counter Banking Services (Secure Cash Parent Customer Invoicing) ---
  { 
    itemId: '30', 
    code: 'CB',
    itemName: 'Counter Banking', 
    netsuiteItemId: '30',
    netsuiteItemName: 'Counter Banking',
    defaultRate: 15.00, 
    category: 'Banking', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Counter Banking' 
  },
  { 
    itemId: '54', 
    code: 'CB: Petty Cash',
    itemName: 'Counter Banking: Petty Cash', 
    netsuiteItemId: '54',
    netsuiteItemName: 'Counter Banking: Petty Cash',
    defaultRate: 15.00, 
    category: 'Banking', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Counter Banking: Petty Cash' 
  },
  { 
    itemId: '9576', 
    code: 'CB: > 10 Bags',
    itemName: 'Counter Banking > 10 bags', 
    netsuiteItemId: '9576',
    netsuiteItemName: 'Counter Banking > 10 bags',
    defaultRate: 20.00, 
    category: 'Banking', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Counter Banking > 10 bags' 
  },
  { 
    itemId: '504', 
    code: 'Bank Deposit',
    itemName: 'Bank Deposit', 
    netsuiteItemId: '504',
    netsuiteItemName: 'Bank Deposit',
    defaultRate: 15.00, 
    category: 'Ancillary', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Banking & Deposit Drop-off' 
  },
  { 
    itemId: '505', 
    code: 'Interoffice Courier',
    itemName: 'Interoffice Courier', 
    netsuiteItemId: '505',
    netsuiteItemName: 'Interoffice Courier',
    defaultRate: 20.00, 
    category: 'Ancillary', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Point to Point Interoffice Transport' 
  },
  { 
    itemId: '8981', 
    code: 'MP Parcel Pickup',
    itemName: 'MP Parcel Pickup', 
    netsuiteItemId: '8981',
    netsuiteItemName: 'MP Parcel Pickup',
    defaultRate: 5.00, 
    category: 'Parcels', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'MP Parcel Pickup' 
  },
  { 
    itemId: '509', 
    code: 'Custom Service',
    itemName: 'Custom Service', 
    netsuiteItemId: '509',
    netsuiteItemName: 'Custom Service',
    defaultRate: 0.00, 
    category: 'Custom', 
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Custom Scheduled Service' 
  },
  // --- Bundled Packages & Extended PO Services ---
  {
    itemId: '76',
    code: 'Package: AMPO & PMPO',
    itemName: 'Package: Pickup from PO & Lodge Outgoing Mail',
    netsuiteItemId: '76',
    netsuiteItemName: 'Package: Pickup from PO & Lodge Outgoing Mail',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMPO & PMPO'
  },
  {
    itemId: '10793',
    code: 'Package: AMPO & PMPO 2',
    itemName: 'Package: Pickup from PO & Lodge Outgoing Mail 2',
    netsuiteItemId: '10793',
    netsuiteItemName: 'Package: Pickup from PO & Lodge Outgoing Mail 2',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMPO & PMPO 2'
  },
  {
    itemId: '10794',
    code: 'Package: AMPO & PMPO 3',
    itemName: 'Package: Pickup from PO & Lodge Outgoing Mail 3',
    netsuiteItemId: '10794',
    netsuiteItemName: 'Package: Pickup from PO & Lodge Outgoing Mail 3',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMPO & PMPO 3'
  },
  {
    itemId: '79',
    code: 'Package: AMPO & H2H',
    itemName: 'Package: Pickup from PO & Hand to Hand Delivery',
    netsuiteItemId: '79',
    netsuiteItemName: 'Package: Pickup from PO & Hand to Hand Delivery',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMPO & H2H'
  },
  {
    itemId: '78',
    code: 'Package: AMPO 2 PO Box',
    itemName: 'Package: Pickup & Delivery from 2 PO',
    netsuiteItemId: '78',
    netsuiteItemName: 'Package: Pickup & Delivery from 2 PO',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMPO 2 PO Box'
  },
  {
    itemId: '77',
    code: 'Package: AMPO, PMPO & EB',
    itemName: 'Package: Pickup from PO, Lodge Outgoing Mail & Express Bank',
    netsuiteItemId: '77',
    netsuiteItemName: 'Package: Pickup from PO, Lodge Outgoing Mail & Express Bank',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMPO, PMPO & EB'
  },
  {
    itemId: '9223',
    code: 'Package: AMST & AMPO',
    itemName: 'Package: Pick Up and Delivery of Street & PO',
    netsuiteItemId: '9223',
    netsuiteItemName: 'Package: Pick Up and Delivery of Street & PO',
    defaultRate: 175.00,
    category: 'Bundled Packages',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'Package: AMST & AMPO'
  },
  {
    itemId: '61',
    code: 'AMPO 3',
    itemName: 'Pick up and Delivery from PO 3',
    netsuiteItemId: '61',
    netsuiteItemName: 'Pick up and Delivery from PO 3',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 3'
  },
  {
    itemId: '72',
    code: 'AMPO 4',
    itemName: 'Pick up and Delivery from PO 4',
    netsuiteItemId: '72',
    netsuiteItemName: 'Pick up and Delivery from PO 4',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 4'
  },
  {
    itemId: '8907',
    code: 'AMPO 5',
    itemName: 'Pick up and Delivery from PO 5',
    netsuiteItemId: '8907',
    netsuiteItemName: 'Pick up and Delivery from PO 5',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 5'
  },
  {
    itemId: '8908',
    code: 'AMPO 6',
    itemName: 'Pick up and Delivery from PO 6',
    netsuiteItemId: '8908',
    netsuiteItemName: 'Pick up and Delivery from PO 6',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 6'
  },
  {
    itemId: '8909',
    code: 'AMPO 7',
    itemName: 'Pick up and Delivery from PO 7',
    netsuiteItemId: '8909',
    netsuiteItemName: 'Pick up and Delivery from PO 7',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 7'
  },
  {
    itemId: '8910',
    code: 'AMPO 8',
    itemName: 'Pick up and Delivery from PO 8',
    netsuiteItemId: '8910',
    netsuiteItemName: 'Pick up and Delivery from PO 8',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 8'
  },
  {
    itemId: '8911',
    code: 'AMPO 9',
    itemName: 'Pick up and Delivery from PO 9',
    netsuiteItemId: '8911',
    netsuiteItemName: 'Pick up and Delivery from PO 9',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 9'
  },
  {
    itemId: '8912',
    code: 'AMPO 10',
    itemName: 'Pick up and Delivery from PO 10',
    netsuiteItemId: '8912',
    netsuiteItemName: 'Pick up and Delivery from PO 10',
    defaultRate: 12.50,
    category: 'Postal',
    itemType: 'service',
    isFixedRate: false,
    defaultFrequency: 'Mon,Tue,Wed,Thu,Fri',
    description: 'AMPO 10'
  },

  // --- Extras / Ancillary Items ---
  {
    itemId: '32',
    code: 'Parcel Collection',
    itemName: 'Parcel Collection',
    netsuiteItemId: '32',
    netsuiteItemName: 'Parcel Collection',
    defaultRate: 2.00,
    category: 'Ancillary',
    itemType: 'extra',
    isFixedRate: true, // Fixed $2.00 per parcel collection
    defaultFrequency: 'Adhoc',
    description: 'Parcel Collection ($2.00)'
  },
  { 
    itemId: '10910', 
    code: '10910',
    itemName: 'Additional LPO Bag', 
    netsuiteItemId: '10910',
    netsuiteItemName: 'Additional LPO Bag',
    defaultRate: 3.50, 
    category: 'Ancillary', 
    itemType: 'extra',
    isFixedRate: true, // Predefined fixed price $3.50
    defaultFrequency: 'Adhoc',
    description: 'Additional Post Office Mail Bag ($3.50 fixed)' 
  },
  { 
    itemId: '10911', 
    code: '10911',
    itemName: 'Administration Fee', 
    netsuiteItemId: '10911',
    netsuiteItemName: 'Administration Fee',
    defaultRate: 9.00, 
    category: 'Ancillary', 
    itemType: 'extra',
    isFixedRate: true, // Predefined fixed price $9.00
    defaultFrequency: 'Adhoc',
    description: 'Standard Monthly Account Administration Fee ($9.00 fixed)' 
  },
  { 
    itemId: '10912', 
    code: '10912',
    itemName: 'Extra Satchel / Heavy Bag', 
    netsuiteItemId: '10912',
    netsuiteItemName: 'Extra Satchel / Heavy Bag',
    defaultRate: 5.00, 
    category: 'Ancillary', 
    itemType: 'extra',
    isFixedRate: true, // Predefined fixed price $5.00
    defaultFrequency: 'Adhoc',
    description: 'Over-capacity satchel fee ($5.00 fixed)' 
  },
  { 
    itemId: '10913', 
    code: '10913',
    itemName: 'Key Service Fee', 
    netsuiteItemId: '10913',
    netsuiteItemName: 'Key Service Fee',
    defaultRate: 25.00, 
    category: 'Ancillary', 
    itemType: 'extra',
    isFixedRate: true, // Predefined fixed price $25.00
    defaultFrequency: 'Adhoc',
    description: 'Key Management & Security Deposit ($25.00 fixed)' 
  },
  { 
    itemId: '10914', 
    code: '10914',
    itemName: 'Adhoc Courier Extra', 
    netsuiteItemId: '10914',
    netsuiteItemName: 'Adhoc Courier Extra',
    defaultRate: 15.00, 
    category: 'Ancillary', 
    itemType: 'extra',
    isFixedRate: false, // Editable rate
    defaultFrequency: 'Adhoc',
    description: 'Adhoc courier surcharge or special run' 
  },
  { 
    itemId: '10999', 
    code: '10999',
    itemName: 'Custom Extra', 
    netsuiteItemId: '10999',
    netsuiteItemName: 'Custom Extra',
    defaultRate: 0.00, 
    category: 'Custom', 
    itemType: 'extra',
    isFixedRate: false, // Editable rate
    defaultFrequency: 'Adhoc',
    description: 'Custom extra or one-off charge' 
  },
];

export const AVAILABLE_SERVICES = STANDARD_NETSUITE_SERVICES.filter(s => s.itemType === 'service');
export const AVAILABLE_EXTRAS = STANDARD_NETSUITE_SERVICES.filter(s => s.itemType === 'extra');

/**
 * Determines whether GST is applied (10%) or free (0%) for a given service or line item.
 * Defaults to true ('Yes') unless explicitly configured as 'No' or false.
 */
export function isLineGstApplied(item?: { gstApplicable?: 'Yes' | 'No' | boolean | string } | null): boolean {
  if (!item) return true;
  const val = item.gstApplicable;
  if (val === 'No' || val === false || String(val).trim().toLowerCase() === 'no') {
    return false;
  }
  return true;
}

const FUEL_EXEMPT_COGS_PATTERN = /^cogs\s*\(\s*(?:no\s*)?gst\s*\)$/i;

/**
 * Returns true if a line item is a COGS line item ("COGS (No GST)" or "COGS (GST)").
 */
export function isCogsLineItem(
  item?: {
    itemName?: string;
    service?: string;
    itemCode?: string;
    code?: string;
    displayName?: string;
    netsuiteItemName?: string;
    name?: string;
  } | null
): boolean {
  if (!item) return false;
  const candidates = [
    item.itemName,
    item.service,
    item.itemCode,
    item.code,
    item.displayName,
    item.netsuiteItemName,
    item.name,
  ];
  return candidates.some((c) => {
    const trimmed = String(c ?? '').trim();
    return trimmed.length > 0 && FUEL_EXEMPT_COGS_PATTERN.test(trimmed);
  });
}

/**
 * Returns true if a line item is exempt from fuel surcharge (e.g. "COGS (No GST)" or "COGS (GST)").
 */
export function isFuelSurchargeExemptLineItem(
  item?: {
    itemName?: string;
    service?: string;
    itemCode?: string;
    code?: string;
    displayName?: string;
    netsuiteItemName?: string;
    name?: string;
  } | null
): boolean {
  return isCogsLineItem(item);
}

/**
 * Calculates the fuel-surcharge-eligible subtotal (excluding exempt items such as "COGS (No GST)" and "COGS (GST)").
 */
export function calculateFuelSurchargeBaseSubtotal(
  lines: Array<{
    amount?: number | string;
    totalAmount?: number | string;
    itemName?: string;
    service?: string;
    itemCode?: string;
    code?: string;
    displayName?: string;
    netsuiteItemName?: string;
    name?: string;
  }> = [],
  adminFeeTotal = 0
): number {
  const eligibleLinesTotal = (lines || []).reduce((acc, l) => {
    if (isFuelSurchargeExemptLineItem(l)) return acc;
    const raw = l?.amount ?? l?.totalAmount ?? 0;
    const amt = typeof raw === 'number' ? raw : parseFloat(String(raw || '0'));
    return acc + (isNaN(amt) ? 0 : amt);
  }, 0);
  const safeAdminFee = Number(adminFeeTotal) || 0;
  return Number((eligibleLinesTotal + safeAdminFee).toFixed(2));
}

/**
 * Calculates the fuel surcharge dollar amount from the eligible base subtotal and percentage rate.
 */
export function calculateFuelSurchargeAmount(
  baseSubtotal: number,
  fuelSurchargePercent: number,
  includeFuelSurcharge: boolean
): number {
  if (!includeFuelSurcharge) return 0;
  const rate = Number(fuelSurchargePercent) || 0;
  const base = Number(baseSubtotal) || 0;
  if (rate <= 0 || base <= 0) return 0;
  return Number(((base * rate) / 100).toFixed(2));
}

function searchServicePool(raw: string, pool: ServiceCatalogItem[]): ServiceCatalogItem | null {
  const lower = raw.toLowerCase().trim();
  const normalized = lower.replace(/[^a-z0-9]/g, '');
  if (!lower) return null;

  // 1. Exact match by code (e.g. "AMPO", "AMPO 2", "PMPO 2", "Package: AMPO & PMPO", "10910")
  const exactByCode = pool.find(s => (s.code || '').trim().toLowerCase() === lower);
  if (exactByCode) return exactByCode;

  // 2. Normalized alphanumeric match by code (e.g. "AMPO 2" matches "AMPO2")
  const normByCode = pool.find(s => (s.code || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalized);
  if (normByCode) return normByCode;

  // 3. Exact match by netsuiteItemName or itemName
  const exactByName = pool.find(s => 
    (s.netsuiteItemName || '').trim().toLowerCase() === lower || 
    (s.itemName || '').trim().toLowerCase() === lower ||
    ((s as any).name || '').trim().toLowerCase() === lower
  );
  if (exactByName) return exactByName;

  // 4. Normalized alphanumeric match by netsuiteItemName or itemName
  const normByName = pool.find(s => 
    (s.netsuiteItemName || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalized ||
    (s.itemName || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalized ||
    ((s as any).name || '').toLowerCase().replace(/[^a-z0-9]/g, '') === normalized
  );
  if (normByName) return normByName;

  // 4b. Handle minor trailing truncation on package netsuiteItemName (e.g. "Package: Pickup from PO & Lodge Outgoing Mai")
  if (lower.startsWith('package:') && normalized.length >= 20 && !/\d$/.test(normalized)) {
    const prefixMatch = pool.find(s => {
      const sNorm = (s.netsuiteItemName || s.itemName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      return sNorm && !/\d$/.test(sNorm) && (sNorm.startsWith(normalized) || normalized.startsWith(sNorm));
    });
    if (prefixMatch) return prefixMatch;
  }

  // 5. Match by itemId / netsuiteItemId / id
  const exactById = pool.find(s => 
    String(s.netsuiteItemId || '').trim() === raw || 
    String(s.itemId || '').trim() === raw ||
    String((s as any).id || '').trim() === raw ||
    String((s as any).docId || '').trim() === raw
  );
  if (exactById) return exactById;

  // 6. Numbered / multi-frequency services (e.g. "AMPO 2", "AMPO 3", "PMPO 2", "H2H 2")
  const numMatch = lower.match(/^([a-z0-9]+)\s*(\d+)$/i);
  if (numMatch) {
    const baseCode = numMatch[1].toLowerCase();
    const num = numMatch[2];
    const targetWithSpace = `${baseCode} ${num}`;
    const targetNoSpace = `${baseCode}${num}`;
    const foundNum = pool.find(s => {
      const sCode = (s.code || '').toLowerCase().trim();
      const sNorm = sCode.replace(/[^a-z0-9]/g, '');
      return sCode === targetWithSpace || sNorm === targetNoSpace;
    });
    if (foundNum) return foundNum;
  }

  return null;
}

/**
 * Resolves standard NetSuite item details from service name or keyword
 */
export function resolveServiceCatalogItem(
  serviceName?: string | { name?: string; service?: string; itemName?: string; itemCode?: string; code?: string; netsuiteItemName?: string; itemId?: string; netsuiteItemId?: string; rate?: number | string; price?: number | string; itemType?: string } | null,
  customCatalog?: ServiceCatalogItem[]
): ServiceCatalogItem | null {
  if (!serviceName) return null;

  if (typeof serviceName === 'object') {
    const rawRate = Number((serviceName as any).rate ?? (serviceName as any).price);
    const candidates = [
      serviceName.itemCode,
      serviceName.code,
      serviceName.name,
      serviceName.service,
      serviceName.itemName,
      serviceName.netsuiteItemName,
      serviceName.netsuiteItemId,
      serviceName.itemId,
    ].filter(Boolean) as string[];

    // If rate is hardcoded to $2 on a parcel item, it is the Extra "Parcel Collection" (ID 32), not "MP Parcel Pickup"
    if (
      !isNaN(rawRate) &&
      rawRate === 2 &&
      candidates.some(c => {
        const cl = String(c).toLowerCase().trim();
        return (
          cl === 'parcel pickup' ||
          cl === 'mp parcel pickup' ||
          cl === 'parcel collection' ||
          cl === '506' ||
          cl === '32'
        );
      })
    ) {
      return resolveServiceCatalogItem('Parcel Collection', customCatalog);
    }

    for (const c of candidates) {
      const found = resolveServiceCatalogItem(c, customCatalog);
      if (found) return found;
    }
    return null;
  }

  const raw = String(serviceName).trim();
  if (!raw) return null;
  const lower = raw.toLowerCase();

  if (!customCatalog || customCatalog.length === 0) {
    return null;
  }

  const pool: ServiceCatalogItem[] = customCatalog.map((c: any) => {
    const rawCat = String(c.category || '').trim();
    const isExtra = c.itemType === 'extra' || rawCat.toLowerCase().includes('extra');
    const code = String(c.code || c.name || c.id || c.docId || '').trim();
    const netsuiteItemId = String(c.netsuiteItemId || c.itemId || c.id || c.docId || '').trim();
    const netsuiteItemName = String(c.netsuiteItemName || c.itemName || c.name || code).trim();
    return {
      ...c,
      itemId: netsuiteItemId,
      code,
      itemName: netsuiteItemName,
      netsuiteItemId,
      netsuiteItemName,
      defaultRate: Number(c.basePrice ?? c.defaultRate ?? 0),
      category: rawCat || (isExtra ? 'Extras' : 'Services'),
      itemType: (isExtra ? 'extra' : 'service') as CatalogItemType,
    };
  });

  const fromCustom = searchServicePool(raw, pool);
  if (fromCustom) return fromCustom;

  const numMatch = lower.match(/^([a-z0-9]+)\s*(\d+)$/i);

  // 7. Base aliases within the active catalog (ONLY when NOT having a specific number like 2, 3, etc.)
  if (!numMatch) {
    if (lower === 'ampo' || lower === 'am po' || lower === 'am pickup') {
      return pool.find(s => (s.code || '').toLowerCase() === 'ampo') || null;
    }
    if (lower === 'amstreet' || lower === 'am street' || lower === 'amst') {
      return (
        pool.find(
          s =>
            (s.code || '').toLowerCase() === 'amstreet' ||
            (s.code || '').toLowerCase() === 'am street' ||
            s.itemId === '138' ||
            (s.itemName || '').toLowerCase() === 'pickup and delivery of street addressed mail'
        ) || null
      );
    }
    if (lower === 'pmpo' || lower === 'pm po' || lower === 'pm lodge' || lower === 'pm lodgement') {
      return pool.find(s => (s.code || '').toLowerCase() === 'pmpo') || null;
    }
    if (lower === 'eb' || lower === 'express banking' || lower === 'eb: express banking') {
      return (
        pool.find(
          s =>
            (s.code || '').toLowerCase() === 'eb' ||
            (s.itemName || '').toLowerCase() === 'express banking' ||
            (s.netsuiteItemName || '').toLowerCase() === 'express banking'
        ) || null
      );
    }
    if (lower.includes('petty cash')) {
      return pool.find(s => (s.code || '').toLowerCase() === 'cb: petty cash' || s.itemId === '54' || (s.itemName || '').toLowerCase().includes('petty cash')) || null;
    }
    if (lower.includes('> 10') || lower.includes('10 bags') || lower.includes('>10')) {
      return pool.find(s => (s.code || '').toLowerCase() === 'cb: > 10 bags' || s.itemId === '9576' || (s.itemName || '').toLowerCase().includes('> 10 bags')) || null;
    }
    if (lower === 'cb' || lower === 'counter banking' || lower.includes('counter banking')) {
      return pool.find(s => (s.code || '').toLowerCase() === 'cb' || s.itemId === '30' || (s.itemName || '').toLowerCase() === 'counter banking') || null;
    }
    if (lower === 'parcel collection' || lower.includes('parcel collection')) {
      return (
        pool.find(
          s =>
            (s.code || '').toLowerCase() === 'parcel collection' ||
            (s.itemName || '').toLowerCase() === 'parcel collection' ||
            (s.netsuiteItemName || '').toLowerCase() === 'parcel collection' ||
            String(s.itemId || '').trim() === '32' ||
            String(s.netsuiteItemId || '').trim() === '32'
        ) ||
        STANDARD_NETSUITE_SERVICES.find(s => s.itemId === '32' || s.code === 'Parcel Collection') ||
        null
      );
    }
    if (
      lower === 'mp parcel pickup' ||
      lower === 'parcel pickup' ||
      lower.includes('parcel pickup') ||
      lower.includes('localmile')
    ) {
      return (
        pool.find(
          s =>
            (s.code || '').toLowerCase() === 'mp parcel pickup' ||
            (s.itemName || '').toLowerCase() === 'mp parcel pickup' ||
            (s.netsuiteItemName || '').toLowerCase() === 'mp parcel pickup' ||
            String(s.itemId || '').trim() === '8981' ||
            String(s.netsuiteItemId || '').trim() === '8981' ||
            (s.code || '').toLowerCase().includes('parcel pickup') ||
            (s.itemName || '').toLowerCase().includes('parcel pickup')
        ) || null
      );
    }
  }

  if (lower === '32') {
    return (
      pool.find(
        s =>
          (s.code || '').toLowerCase() === 'parcel collection' ||
          (s.itemName || '').toLowerCase() === 'parcel collection' ||
          (s.netsuiteItemName || '').toLowerCase() === 'parcel collection' ||
          String(s.itemId || '').trim() === '32' ||
          String(s.netsuiteItemId || '').trim() === '32'
      ) ||
      STANDARD_NETSUITE_SERVICES.find(s => s.itemId === '32' || s.code === 'Parcel Collection') ||
      null
    );
  }

  if (lower === '506' || lower === '8981') {
    return (
      pool.find(
        s =>
          (s.code || '').toLowerCase() === 'mp parcel pickup' ||
          (s.itemName || '').toLowerCase() === 'mp parcel pickup' ||
          (s.netsuiteItemName || '').toLowerCase() === 'mp parcel pickup' ||
          String(s.itemId || '').trim() === '8981' ||
          String(s.netsuiteItemId || '').trim() === '8981'
      ) || null
    );
  }

  return null;
}

/**
 * Resolves the canonical service `code` (e.g. "Package: AMPO & PMPO") and `netsuiteItemName`
 * (e.g. "Package: Pickup from PO & Lodge Outgoing Mail") for any service reference or line item.
 */
export function resolveCanonicalServiceIdentity(
  itemOrName: any,
  catalog?: any[]
): { code: string; netsuiteItemName: string; itemId: string; matched: ServiceCatalogItem | null } {
  const normalizedCatalog: ServiceCatalogItem[] | undefined = Array.isArray(catalog) && catalog.length > 0
    ? catalog.map((c: any) => {
        const rawCat = String(c.category || 'Services').trim();
        const isExtra = c.itemType === 'extra' || rawCat.toLowerCase().includes('extra');
        return {
          itemId: String(c.netsuiteItemId || c.itemId || c.id || c.docId || '').trim(),
          code: String(c.code || c.name || c.id || '').trim(),
          itemName: String(c.netsuiteItemName || c.itemName || c.name || c.code || '').trim(),
          netsuiteItemId: String(c.netsuiteItemId || c.itemId || c.id || c.docId || '').trim(),
          netsuiteItemName: String(c.netsuiteItemName || c.itemName || c.name || c.code || '').trim(),
          defaultRate: Number(c.basePrice ?? c.defaultRate ?? 0),
          category: rawCat,
          itemType: (isExtra ? 'extra' : 'service') as CatalogItemType,
        };
      })
    : undefined;

  const matched = resolveServiceCatalogItem(itemOrName, normalizedCatalog);

  const rawCode = typeof itemOrName === 'string'
    ? itemOrName.trim()
    : String(itemOrName?.itemCode || itemOrName?.code || itemOrName?.name || itemOrName?.service || itemOrName?.itemName || '').trim();
  const rawName = typeof itemOrName === 'string'
    ? itemOrName.trim()
    : String(itemOrName?.netsuiteItemName || itemOrName?.itemName || itemOrName?.displayName || itemOrName?.name || itemOrName?.service || '').trim();
  const rawId = typeof itemOrName === 'object' && itemOrName
    ? String(itemOrName?.netsuiteItemId || itemOrName?.itemId || itemOrName?.id || '').trim()
    : '';

  return {
    code: String(matched?.code || rawCode || rawName).trim(),
    netsuiteItemName: String(matched?.netsuiteItemName || matched?.itemName || rawName || rawCode).trim(),
    itemId: String(matched?.netsuiteItemId || matched?.itemId || rawId).trim(),
    matched,
  };
}

/**
 * Checks whether two service references (e.g. a company service and an invoice line item,
 * or "Package: AMPO & PMPO" and "Package: Pickup from PO & Lodge Outgoing Mail") represent the same service.
 */
export function areSameServiceItem(a: any, b: any, catalog?: any[]): boolean {
  if (!a || !b) return false;
  const idA = resolveCanonicalServiceIdentity(a, catalog);
  const idB = resolveCanonicalServiceIdentity(b, catalog);

  const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

  const codesA = new Set([idA.code.toLowerCase(), idA.netsuiteItemName.toLowerCase()].filter(Boolean));
  const codesB = new Set([idB.code.toLowerCase(), idB.netsuiteItemName.toLowerCase()].filter(Boolean));
  for (const ca of codesA) {
    if (codesB.has(ca)) return true;
  }

  const normsA = new Set([norm(idA.code), norm(idA.netsuiteItemName)].filter(Boolean));
  const normsB = new Set([norm(idB.code), norm(idB.netsuiteItemName)].filter(Boolean));
  for (const na of normsA) {
    if (normsB.has(na)) return true;
  }

  if (idA.matched && idB.matched && idA.itemId && idB.itemId && idA.itemId === idB.itemId) {
    return true;
  }

  return false;
}

/**
 * Deduplicates a company's `services` array so entries stored by `code` (e.g. "Package: AMPO & PMPO")
 * and entries stored by `netsuiteItemName` (e.g. "Package: Pickup from PO & Lodge Outgoing Mail")
 * are merged into a single service entry using the canonical `code` from the `services` collection.
 */
export function deduplicateCompanyServices<T extends Record<string, any>>(
  services: T[],
  catalog?: any[]
): T[] {
  if (!Array.isArray(services) || services.length === 0) return [];

  const result: T[] = [];

  const hasValidFreq = (freq: any): boolean => {
    if (!freq) return false;
    if (Array.isArray(freq)) return freq.length > 0;
    if (typeof freq === 'string') return freq.trim().length > 0;
    return false;
  };

  for (const svc of services) {
    if (!svc || typeof svc !== 'object') continue;
    const identity = resolveCanonicalServiceIdentity(svc, catalog);
    const canonicalName = identity.code || String(svc.name || svc.service || '').trim();
    if (!canonicalName) continue;

    const existingIdx = result.findIndex(existing => areSameServiceItem(existing, svc, catalog));

    if (existingIdx === -1) {
      const desc = (svc.description || svc.details || '').trim();
      result.push({
        ...svc,
        name: canonicalName,
        ...(desc ? { description: desc, details: desc } : {}),
      });
    } else {
      const existing = result[existingIdx];
      const existingHasFreq = hasValidFreq(existing.frequency);
      const incomingHasFreq = hasValidFreq(svc.frequency);

      // Prefer incoming frequency if existing has no frequency or incoming was updated more recently
      const mergedFrequency = incomingHasFreq ? svc.frequency : (existingHasFreq ? existing.frequency : svc.frequency);

      const existingRate = Number(existing.rate ?? existing.price ?? 0);
      const incomingRate = Number(svc.rate ?? svc.price ?? 0);
      const mergedRate = (!isNaN(incomingRate) && incomingRate > 0)
        ? incomingRate
        : (!isNaN(existingRate) ? existingRate : 0);

      // Preserve the earliest / original startDate
      let mergedStartDate = existing.startDate || svc.startDate;
      if (existing.startDate && svc.startDate) {
        const d1 = new Date(existing.startDate).getTime();
        const d2 = new Date(svc.startDate).getTime();
        if (!isNaN(d1) && !isNaN(d2)) {
          mergedStartDate = d1 <= d2 ? existing.startDate : svc.startDate;
        }
      }

      const mergedDescription = (svc.description || svc.details || existing.description || existing.details || '').trim();
      const mergedDetails = (svc.details || svc.description || existing.details || existing.description || '').trim();

      result[existingIdx] = {
        ...existing,
        ...svc,
        name: canonicalName,
        frequency: mergedFrequency,
        rate: mergedRate,
        ...(mergedStartDate ? { startDate: mergedStartDate } : {}),
        ...(mergedDescription ? { description: mergedDescription, details: mergedDetails } : {}),
      };
    }
  }

  return result;
}

/**
 * The only services allowed for Secure Cash special customer accounts billed to the parent company.
 */
export const SECURE_CASH_PARENT_ALLOWED_SERVICES = [
  'Counter Banking',
  'Counter Banking: Petty Cash',
  'Counter Banking > 10 bags',
] as const;

/**
 * Checks if a given service item, line draft, or name string is one of the 3 allowed line items
 * for a Secure Cash special customer account billed to the parent company.
 */
export function isSecureCashParentAllowedService(
  itemOrName?: string | { itemName?: string; code?: string; netsuiteItemName?: string; itemCode?: string } | null
): boolean {
  if (!itemOrName) return false;
  const raw = typeof itemOrName === 'string'
    ? itemOrName
    : (itemOrName.netsuiteItemName || itemOrName.itemName || itemOrName.itemCode || itemOrName.code || '');
  const clean = String(raw).toLowerCase().trim();

  // 1. Counter Banking: Petty Cash
  if (clean.includes('petty cash')) return true;

  // 2. Counter Banking > 10 bags
  if (clean.includes('> 10') || clean.includes('10 bags') || clean.includes('>10')) return true;

  // 3. Counter Banking base (e.g. "Counter Banking", "CB", "Counter Banking 1", "CB 1")
  if (
    clean === 'counter banking' ||
    clean === 'cb' ||
    clean === 'counterbanking' ||
    clean === 'counter banking 1' ||
    clean === 'cb 1' ||
    clean === '30'
  ) {
    return true;
  }

  return false;
}

/**
 * Checks if the current user is an internal role allowed to create customer invoices
 * (Admins, Superadmins, Finance, Finance Manager).
 */
export function canCreateInvoiceFromCompanyProfile(
  userProfile: UserProfile | Partial<UserProfile> | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin) return true;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;
  if (userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) return true;

  const activeRole = String(userProfile.activeRole || userProfile.defaultRole || userProfile.role || '').trim().toLowerCase();
  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());

  const internalAllowedRoles = [
    'admin',
    'superadmin',
    'finance',
    'debt management',
    'finance manager',
    'finanace manager',
  ];

  return (
    internalAllowedRoles.includes(activeRole) ||
    assignedRoles.some(r => internalAllowedRoles.includes(r))
  );
}

/**
 * Checks if the current user has permission to create customer invoices.
 * Allows Superadmins, Admins, Finance, Finance Manager, and Franchisee users granted access (e.g. Alexandria, Waterloo, Byron Bay, or enabled case-by-case).
 */
export function canCreateCustomerInvoice(
  userProfile: UserProfile | Partial<UserProfile> | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (canCreateInvoiceFromCompanyProfile(userProfile, isSuperAdmin)) {
    return true;
  }

  if (isFranchiseeRole(userProfile)) {
    return hasFranchiseeCustomerInvoicingAccess(userProfile);
  }

  return false;
}

/**
 * Checks if the current user has permission to delete customer invoices.
 * Restricted strictly to Admins and Superadmins.
 */
export function canDeleteCustomerInvoice(
  userProfile: UserProfile | Partial<UserProfile> | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin) return true;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;
  if (userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) return true;

  const activeRole = String(userProfile.activeRole || userProfile.defaultRole || userProfile.role || '').trim().toLowerCase();
  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());

  const allowedAdminRoles = ['admin', 'superadmin', 'super user'];

  return (
    allowedAdminRoles.includes(activeRole) ||
    assignedRoles.some(r => allowedAdminRoles.includes(r))
  );
}
