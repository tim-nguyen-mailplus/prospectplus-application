import type { CommissionModelType } from './services-types';

export type SurchargeCalculationType = 'percentage' | 'fixed' | 'auto';

export interface SurchargeFeeItemDoc {
  id: string;
  name: string;
  code?: string;
  netsuiteItemName: string;
  netsuiteItemId?: string;
  calculationType: SurchargeCalculationType;
  defaultRate?: number | null;
  gstApplicable: 'Yes' | 'No' | boolean;
  partnerCommissionModel: CommissionModelType;
  partnerCommissionRate?: number | string | null;
  revenueAccountCode: string;
  commissionAccountCode?: string;
  description?: string;
  isAutoCalculated: true;
  isActive: boolean;
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
  updatedBy?: string;
}

export const DEFAULT_SURCHARGES_AND_FEES: SurchargeFeeItemDoc[] = [
  {
    id: 'fuel_surcharge',
    name: 'Fuel Surcharge',
    code: 'Fuel Surcharge',
    netsuiteItemName: 'Fuel Surcharge',
    netsuiteItemId: '9565',
    calculationType: 'percentage',
    defaultRate: null,
    gstApplicable: 'Yes',
    partnerCommissionModel: 'Percentage of Sales - Franchisee Defined',
    partnerCommissionRate: null,
    revenueAccountCode: '4500',
    commissionAccountCode: '5110',
    description:
      'Automatically calculated percentage surcharge on invoice subtotal. Hidden from quote, signup, and invoice line-item dropdowns.',
    isAutoCalculated: true,
    isActive: true,
  },
  {
    id: 'account_administration_fee',
    name: 'Account Administration Fee',
    code: 'Admin Fee',
    netsuiteItemName: 'Account Administration Fee',
    netsuiteItemId: '8729',
    calculationType: 'fixed',
    defaultRate: null,
    gstApplicable: 'Yes',
    partnerCommissionModel: 'No Franchisee Commission',
    partnerCommissionRate: 0,
    revenueAccountCode: '4400',
    description:
      'Automatically applied account administration fee (100% Franchisor retained). Hidden from quote, signup, and invoice line-item dropdowns.',
    isAutoCalculated: true,
    isActive: true,
  },
];

const BUILTIN_SURCHARGE_NAMES_LOWER = new Set([
  'fuel surcharge',
  'account administration fee',
  'administration fee',
  'admin fee',
  'account admin fee',
]);

const BUILTIN_SURCHARGE_IDS_LOWER = new Set([
  'fuel_surcharge',
  '9565',
  '10909',
  '8729',
  'account_administration_fee',
]);

/**
 * Returns true if a line item is an auto-calculated surcharge or fee that must NOT
 * be shown in user-selectable dropdowns for quoting, signups, or invoice creation.
 */
export function isSurchargeOrFeeLineItem(
  item: {
    id?: string;
    code?: string;
    name?: string;
    netsuiteItemName?: string;
    netsuiteItemId?: string;
    isAutoCalculated?: boolean;
  },
  extraItems?: SurchargeFeeItemDoc[]
): boolean {
  if (item.isAutoCalculated === true) return true;

  const idLower = String(item.id || '').trim().toLowerCase();
  const nsIdLower = String(item.netsuiteItemId || '').trim().toLowerCase();
  const codeLower = String(item.code || '').trim().toLowerCase();
  const nameLower = String(item.name || '').trim().toLowerCase();
  const nsNameLower = String(item.netsuiteItemName || '').trim().toLowerCase();

  if (BUILTIN_SURCHARGE_IDS_LOWER.has(idLower) || BUILTIN_SURCHARGE_IDS_LOWER.has(nsIdLower)) {
    return true;
  }

  for (const candidate of [codeLower, nameLower, nsNameLower]) {
    if (!candidate) continue;
    if (
      BUILTIN_SURCHARGE_NAMES_LOWER.has(candidate) ||
      candidate.includes('fuel surcharge') ||
      candidate.includes('administration fee')
    ) {
      return true;
    }
  }

  if (extraItems && extraItems.length > 0) {
    return extraItems.some((s) => {
      const sId = String(s.id || '').trim().toLowerCase();
      const sNsId = String(s.netsuiteItemId || '').trim().toLowerCase();
      const sCode = String(s.code || '').trim().toLowerCase();
      const sName = String(s.name || '').trim().toLowerCase();
      const sNsName = String(s.netsuiteItemName || '').trim().toLowerCase();

      return (
        (idLower && (idLower === sId || idLower === sNsId)) ||
        (nsIdLower && (nsIdLower === sId || nsIdLower === sNsId)) ||
        (codeLower && (codeLower === sCode || codeLower === sName || codeLower === sNsName)) ||
        (nameLower && (nameLower === sName || nameLower === sNsName || nameLower === sCode)) ||
        (nsNameLower && (nsNameLower === sNsName || nsNameLower === sName || nsNameLower === sCode))
      );
    });
  }

  return false;
}
