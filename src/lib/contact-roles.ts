export type ContactRole =
  | 'primary'
  | 'accounts_payable'
  | 'decision_maker'
  | 'product_contact'
  | 'shopify_contact';

export interface ContactRoleOption {
  value: ContactRole;
  label: string;
  netsuiteId: string;
  badgeLabel: string;
  badgeClassName: string;
}

export const CONTACT_ROLE_OPTIONS: ContactRoleOption[] = [
  {
    value: 'primary',
    label: 'Primary Contact',
    netsuiteId: '-10',
    badgeLabel: 'Primary',
    badgeClassName: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  {
    value: 'accounts_payable',
    label: 'Accounts Payable',
    netsuiteId: '1',
    badgeLabel: 'Accounts Payable',
    badgeClassName: 'bg-purple-50 text-purple-700 border-purple-200',
  },
  {
    value: 'decision_maker',
    label: 'Decision Maker',
    netsuiteId: '-30',
    badgeLabel: 'Decision Maker',
    badgeClassName: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  },
  {
    value: 'product_contact',
    label: 'Product Contact',
    netsuiteId: '5',
    badgeLabel: 'Product Contact',
    badgeClassName: 'bg-teal-50 text-teal-700 border-teal-200',
  },
  {
    value: 'shopify_contact',
    label: 'Shopify Contact',
    netsuiteId: '7',
    badgeLabel: 'Shopify Contact',
    badgeClassName: 'bg-lime-50 text-lime-700 border-lime-200',
  },
];

const ROLE_BY_VALUE = new Map<string, ContactRoleOption>(
  CONTACT_ROLE_OPTIONS.map((opt) => [opt.value, opt])
);

const ROLE_BY_NETSUITE_ID = new Map<string, ContactRoleOption>(
  CONTACT_ROLE_OPTIONS.map((opt) => [opt.netsuiteId, opt])
);

const ROLE_BY_LABEL = new Map<string, ContactRoleOption>(
  CONTACT_ROLE_OPTIONS.map((opt) => [opt.label.toLowerCase(), opt])
);

export function normalizeContactRole(raw?: string | null): ContactRole | undefined {
  if (!raw) return undefined;
  const trimmed = String(raw).trim();
  if (!trimmed) return undefined;
  const byValue = ROLE_BY_VALUE.get(trimmed.toLowerCase());
  if (byValue) return byValue.value;
  const byId = ROLE_BY_NETSUITE_ID.get(trimmed);
  if (byId) return byId.value;
  const byLabel = ROLE_BY_LABEL.get(trimmed.toLowerCase());
  if (byLabel) return byLabel.value;
  return undefined;
}

export function resolveContactRole(
  contact?: {
    contactRole?: ContactRole | string | null;
    isPrimary?: boolean;
    isAccountsPayable?: boolean;
  } | null
): ContactRole | undefined {
  if (!contact) return undefined;
  const normalized = normalizeContactRole(contact.contactRole);
  if (normalized) return normalized;
  if (contact.isPrimary) return 'primary';
  if (contact.isAccountsPayable) return 'accounts_payable';
  return undefined;
}

export function getContactRoleOption(
  contact?: {
    contactRole?: ContactRole | string | null;
    isPrimary?: boolean;
    isAccountsPayable?: boolean;
  } | null
): ContactRoleOption | undefined {
  const role = resolveContactRole(contact);
  return role ? ROLE_BY_VALUE.get(role) : undefined;
}

export function getNetSuiteContactRoleId(
  contact?: {
    contactRole?: ContactRole | string | null;
    isPrimary?: boolean;
    isAccountsPayable?: boolean;
  } | null
): string {
  return getContactRoleOption(contact)?.netsuiteId ?? '';
}

export function getContactRoleLabel(
  contact?: {
    contactRole?: ContactRole | string | null;
    isPrimary?: boolean;
    isAccountsPayable?: boolean;
  } | null
): string {
  return getContactRoleOption(contact)?.label ?? '';
}
