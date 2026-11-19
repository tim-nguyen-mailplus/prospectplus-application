import type { GLAccountType } from './accounting-types';

export interface NonCustomerItemDoc {
  id: string;
  name: string;
  netsuiteItemName: string;
  netsuiteItemId?: string;
  netsuiteAccountCode: string;
  netsuiteAccountName: string;
  glAccountCode: string;
  glAccountName: string;
  glAccountType: GLAccountType;
  commissionModel: 'No Franchisee Commission';
  commissionRate: 0;
  excludeFromFinancialManagement: boolean;
  description?: string;
  isActive: boolean;
  createdAt?: any;
  updatedAt?: any;
  createdBy?: string;
  updatedBy?: string;
}

export const DEFAULT_NON_CUSTOMER_ITEMS: NonCustomerItemDoc[] = [
  {
    id: 'approved_credits_for_customer_goods',
    name: 'Approved Credits for Customer Goods',
    netsuiteItemName: 'Approved Credits for Customer Goods',
    netsuiteAccountCode: '31133',
    netsuiteAccountName: '31133 COGs',
    glAccountCode: '5200',
    glAccountName: 'Approved Credits for Customer Goods (COGS)',
    glAccountType: 'Expense',
    commissionModel: 'No Franchisee Commission',
    commissionRate: 0,
    excludeFromFinancialManagement: true,
    description:
      'Non-customer COGS credit memo line item mapped from NetSuite 31133 COGs. Excluded from Financial Management and carries 0% franchisee commission.',
    isActive: true,
  },
  {
    id: 'resource',
    name: 'Resource',
    netsuiteItemName: 'Resource',
    netsuiteAccountCode: '42110',
    netsuiteAccountName: '42110 Franchise Territory Income : Franchise Income - On Charges',
    glAccountCode: '4600',
    glAccountName: 'Franchise Territory Income – On Charges',
    glAccountType: 'Revenue',
    commissionModel: 'No Franchisee Commission',
    commissionRate: 0,
    excludeFromFinancialManagement: true,
    description:
      'Non-customer franchise territory on-charge line item mapped from NetSuite 42110. Excluded from Financial Management and carries 0% franchisee commission.',
    isActive: true,
  },
];

const DEFAULT_NON_CUSTOMER_NAMES_LOWER = new Set(
  DEFAULT_NON_CUSTOMER_ITEMS.map((item) => item.name.trim().toLowerCase())
);

/**
 * Returns true if a line item name corresponds to a non-customer internal/GL item
 * (e.g. "Approved Credits for Customer Goods" or "Resource").
 */
export function isNonCustomerLineItem(
  itemName?: unknown,
  extraExcludedNames?: Set<string>
): boolean {
  const normalized = String(itemName ?? '').trim().toLowerCase();
  if (!normalized) return false;
  if (DEFAULT_NON_CUSTOMER_NAMES_LOWER.has(normalized)) return true;
  if (extraExcludedNames && extraExcludedNames.has(normalized)) return true;
  return false;
}

/**
 * Matches a line item against DEFAULT_NON_CUSTOMER_ITEMS or a dynamic list of NonCustomerItemDoc.
 */
export function matchNonCustomerItem(
  itemName?: unknown,
  catalog?: NonCustomerItemDoc[]
): NonCustomerItemDoc | undefined {
  const normalized = String(itemName ?? '').trim().toLowerCase();
  if (!normalized) return undefined;
  const source = catalog && catalog.length > 0 ? catalog : DEFAULT_NON_CUSTOMER_ITEMS;
  return source.find(
    (item) =>
      item.isActive !== false &&
      (item.name.trim().toLowerCase() === normalized ||
        item.netsuiteItemName.trim().toLowerCase() === normalized ||
        item.id.trim().toLowerCase() === normalized)
  );
}
