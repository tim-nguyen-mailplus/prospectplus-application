import { Contact, Lead, UserProfile } from '@/lib/types';
import { isPartnerProgramAccount } from '@/lib/special-customer-utils';
import {
  ALLOWED_CUSTOMER_INVOICING_EMAILS,
  ALLOWED_CUSTOMER_INVOICING_FRANCHISEES,
  MULTISITE_ACCOUNT_MANAGER_UID,
  SUPER_ADMIN_UIDS,
  isMultiSiteBucket,
} from '@/lib/constants';

export function isLeadActionableForUser(
  lead: Lead | null | undefined,
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!lead || !userProfile) return false;

  const role = userProfile.activeRole || userProfile.role || '';
  const roleLower = role.toLowerCase().trim();

  // Admins, Super Admins, Sales Managers, Lead Gen Admins, Outbound Admins, and Marketing Managers can action any lead
  if (
    isSuperAdmin ||
    roleLower === 'admin' ||
    roleLower === 'superadmin' ||
    roleLower === 'sales manager' ||
    roleLower === 'outbound admin' ||
    roleLower === 'lead gen admin' ||
    roleLower === 'marketing manager' ||
    roleLower === 'marketing specialist'
  ) {
    return true;
  }

  // Operations users can action leads in the LPO Network bucket
  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());
  const isOperationsRole =
    roleLower === 'operations' ||
    roleLower === 'operations manager' ||
    roleLower.includes('operations') ||
    assignedRoles.some(r => r === 'operations' || r === 'operations manager' || r.includes('operations'));

  const isLpoNetworkBucket =
    lead.bucket === 'lpo_network' ||
    (lead.bucket as string)?.toLowerCase() === 'lpo_network' ||
    lead.bucket === 'LPO Network';

  if (isLpoNetworkBucket && isOperationsRole) {
    return true;
  }

  const userDisplayName = (userProfile.displayName || '').trim().toLowerCase();
  const userEmail = (userProfile.email || '').trim().toLowerCase();
  const userUid = (userProfile.uid || '').trim().toLowerCase();

  const isAssignedToUser = (assignedValue?: string | null) => {
    if (!assignedValue) return false;
    const val = assignedValue.trim().toLowerCase();
    return val === userDisplayName || val === userEmail || val === userUid;
  };

  // Account Managers: Can action ONLY leads assigned to them, and NOT leads in the Outbound bucket
  if (
    roleLower === 'account manager' ||
    roleLower === 'account managers'
  ) {
    const bucket = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim();
    if (bucket === 'outbound') {
      return false;
    }
    const normalizedDisplayName = userDisplayName.replace(/['’`]/g, "'");
    const isMichaelUser =
      userUid === MULTISITE_ACCOUNT_MANAGER_UID.toLowerCase() ||
      normalizedDisplayName === "michael o'halloran" ||
      normalizedDisplayName === 'michael ohalloran' ||
      normalizedDisplayName.includes("o'halloran");
    if (
      isMichaelUser &&
      (isMultiSiteBucket(lead) ||
        Boolean(lead.parentLeadId || (lead as any).parentCompanyId || lead.isParentLead || lead.isChildLead))
    ) {
      return true;
    }
    return (
      isAssignedToUser(lead.accountManagerAssigned) ||
      isAssignedToUser(lead.salesRepAssigned) ||
      isAssignedToUser((lead as any).assignedTo)
    );
  }

  // Outbound Dialers (role 'user'): Can action ONLY leads in outbound bucket assigned to them
  if (roleLower === 'user' || roleLower === 'dialer' || roleLower === 'dialers') {
    const bucket = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase();
    if (bucket !== 'outbound') {
      return false; // Viewing non-outbound leads is permitted, but logging outcomes/actioning is disabled
    }
    return (
      isAssignedToUser(lead.dialerAssigned) ||
      isAssignedToUser((lead as any).assignedTo) ||
      isAssignedToUser(lead.salesRepAssigned)
    );
  }

  // Customer Success: Can action ONLY leads assigned to them
  if (roleLower === 'customer success') {
    return (
      isAssignedToUser(lead.customerSuccessAssigned) ||
      isAssignedToUser(lead.accountManagerAssigned) ||
      isAssignedToUser((lead as any).assignedTo) ||
      isAssignedToUser(lead.salesRepAssigned)
    );
  }

  // Default: check generic assignedTo
  return isAssignedToUser((lead as any).assignedTo);
}

export function isAccountManagerUser(userProfile?: UserProfile | null): boolean {
  if (!userProfile) return false;
  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  const assignedRoles = (userProfile.assignedRoles || []).map(r => r.toLowerCase().trim());
  const amRoles = ['account manager', 'account managers', 'account_manager', 'accountmanager', 'am'];
  return amRoles.includes(roleLower) || assignedRoles.some(r => amRoles.includes(r));
}

/**
 * Returns true when an Account Manager (without Admin/SuperAdmin/Sales Manager/Head Office privileges)
 * is viewing a Partner Program account (either Main/Parent or End Customer).
 * AMs can view these companies, but cannot send quotes directly and must request from MailPlus IT.
 */
export function isPartnerQuoteRestrictedForUser(
  leadOrCompany: Partial<Lead> | any,
  userProfile?: UserProfile | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!leadOrCompany || !userProfile) return false;
  if (!isPartnerProgramAccount(leadOrCompany)) return false;

  if (isSuperAdmin || (userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) {
    return false;
  }

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());
  const unrestrictedRoles = [
    'admin',
    'superadmin',
    'super user',
    'sales manager',
    'operations',
    'operations manager',
  ];

  if (
    unrestrictedRoles.includes(roleLower) ||
    assignedRoles.some(r => unrestrictedRoles.includes(r))
  ) {
    return false;
  }

  return isAccountManagerUser(userProfile);
}

export function isAccountOrSalesManager(userProfile?: UserProfile | null, isSuperAdmin: boolean = false): boolean {
  if (isSuperAdmin) return true;
  if (!userProfile) return false;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());
  const allowedRoles = [
    'account manager',
    'account managers',
    'sales manager',
    'admin',
    'superadmin',
    'super user',
    'marketing specialist'
  ];

  return allowedRoles.includes(roleLower) || assignedRoles.some(r => allowedRoles.includes(r));
}

export function canReassignLead(
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin) return true;

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  const assignedRoles = (userProfile.assignedRoles || []).map(r => r.toLowerCase().trim());
  const allowedRoles = [
    'admin',
    'superadmin',
    'sales manager',
    'outbound admin',
    'lead gen admin',
    'marketing manager',
    'marketing specialist',
    'account manager',
    'account managers'
  ];
  return allowedRoles.includes(roleLower) || assignedRoles.some(r => allowedRoles.includes(r));
}

export function canChangeBucket(
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin) return true;

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  if (roleLower === 'outbound admin') return false;
  const allowedRoles = [
    'admin',
    'superadmin',
    'sales manager',
    'lead gen admin',
    'marketing manager',
    'marketing specialist',
    'account manager',
    'account managers'
  ];
  return allowedRoles.includes(roleLower);
}

export function isSaleDealsVisible(
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (isSuperAdmin) return true;
  if (!userProfile) return false;

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  if (roleLower === 'superadmin' || roleLower === 'admin') return true;
  return ![
    'user',
    'customer success',
    'customer service'
  ].includes(roleLower);
}

export function isAdminUser(
  userProfile: UserProfile | Partial<UserProfile> | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (isSuperAdmin) return true;
  if (!userProfile) return false;
  if (
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  return roleLower === 'admin' || roleLower === 'superadmin';
}

export function canEditSignedCustomerAddress(
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin || (userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  return roleLower === 'admin' || roleLower === 'superadmin' || roleLower === 'marketing specialist';
}

/**
 * Checks whether a user can edit or delete contacts on a signed customer.
 * Strictly restricted to Admins and Superadmins.
 */
export function canEditOrDeleteSignedCustomerContacts(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;

  const activeRoleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  if (activeRoleLower === 'franchisee' || activeRoleLower.includes('franchisee')) {
    return false;
  }
  if (!activeRoleLower && isFranchiseeRole(userProfile)) {
    return false;
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) ||
    activeRoleLower === 'superadmin' ||
    activeRoleLower === 'admin'
  ) {
    return true;
  }

  return false;
}

/**
 * Checks whether a user can edit or update Company Name and ABN on a signed customer.
 * Strictly restricted to Admins and SuperAdmins.
 */
export function canEditSignedCustomerIdentity(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  return canEditOrDeleteSignedCustomerContacts(userProfile, isSuperAdmin);
}

/**
 * Determines whether a contact has active LocalMile or ShipMate portal access.
 */
export function getContactPortalAccess(contact?: Partial<Contact> | null): {
  hasLocalMile: boolean;
  hasShipMate: boolean;
  hasAnyAccess: boolean;
  platforms: string[];
  platformLabel: string;
} {
  if (!contact) {
    return {
      hasLocalMile: false,
      hasShipMate: false,
      hasAnyAccess: false,
      platforms: [],
      platformLabel: '',
    };
  }

  const hasLocalMile =
    contact.accessToLocalMile === 'yes' ||
    Boolean(contact.localMilePlusAuthLink) ||
    Boolean(contact.securityCode);

  const hasShipMate =
    contact.accessToShipMate === 'yes' ||
    contact.shipmateStatus === 'Activated' ||
    contact.shipmateStatus === 'Password Sent' ||
    (contact.shipmateStatus !== 'No Access' &&
      (Boolean(contact.accountActivated) || Boolean(contact.createPasswordEmailSent)));

  const platforms: string[] = [];
  if (hasLocalMile) platforms.push('LocalMile');
  if (hasShipMate) platforms.push('ShipMate');

  return {
    hasLocalMile,
    hasShipMate,
    hasAnyAccess: hasLocalMile || hasShipMate,
    platforms,
    platformLabel: platforms.join(' & '),
  };
}

/**
 * Resolves a user's effective role, ignoring a stale `activeRole` that is no longer
 * present in `assignedRoles` (mirrors client-side `resolveActiveRole`).
 */
export function resolveEffectiveUserRole(
  userProfile: Partial<UserProfile> | null | undefined
): string {
  if (!userProfile) return '';
  const assigned =
    Array.isArray(userProfile.assignedRoles) && userProfile.assignedRoles.length > 0
      ? userProfile.assignedRoles.map((r) => String(r).trim()).filter(Boolean)
      : null;

  const active = String(userProfile.activeRole || '').trim();
  const def = String(userProfile.defaultRole || '').trim();
  const legacyRole = String(userProfile.role || '').trim();

  if (assigned && assigned.length > 0) {
    if (active && assigned.some((r) => r.toLowerCase() === active.toLowerCase())) {
      return active;
    }
    if (def && assigned.some((r) => r.toLowerCase() === def.toLowerCase())) {
      return def;
    }
    return assigned[0];
  }

  return active || def || legacyRole || '';
}

export function isFranchiseeRole(userProfile: Partial<UserProfile> | null | undefined): boolean {
  if (!userProfile) return false;
  const roleLower = resolveEffectiveUserRole(userProfile).toLowerCase().trim();
  if (roleLower) {
    return roleLower === 'franchisee';
  }
  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());
  return assignedRoles.includes('franchisee');
}

export function canFranchiseeAccessLead(
  lead: Lead | null | undefined,
  userProfile: UserProfile | null | undefined
): boolean {
  if (!userProfile) return false;

  const isFranchisee = isFranchiseeRole(userProfile);

  // Non-franchisee roles are not restricted by franchisee linkage
  if (!isFranchisee) return true;

  // Franchisee role requires lead to exist
  if (!lead) return false;

  // Gather user's linked franchisee names and IDs
  const userFranchiseeNames = new Set<string>();
  const userFranchiseeIds = new Set<string>();

  if (userProfile.franchisee) {
    userFranchiseeNames.add(userProfile.franchisee.trim().toLowerCase());
  }

  if (userProfile.franchiseeId) {
    userFranchiseeIds.add(String(userProfile.franchiseeId).trim().toLowerCase());
  }
  if (userProfile.franchiseeInternalId) {
    userFranchiseeIds.add(String(userProfile.franchiseeInternalId).trim().toLowerCase());
  }
  if ((userProfile as any).activeFranchiseeId) {
    userFranchiseeIds.add(String((userProfile as any).activeFranchiseeId).trim().toLowerCase());
  }

  if (Array.isArray(userProfile.linkedFranchiseeIds)) {
    userProfile.linkedFranchiseeIds.forEach(id => {
      if (id !== undefined && id !== null && String(id).trim()) {
        userFranchiseeIds.add(String(id).trim().toLowerCase());
      }
    });
  }

  if (Array.isArray((userProfile as any).historicalFranchiseeIds)) {
    (userProfile as any).historicalFranchiseeIds.forEach((id: any) => {
      if (id !== undefined && id !== null && String(id).trim()) {
        userFranchiseeIds.add(String(id).trim().toLowerCase());
      }
    });
  }

  if (Array.isArray((userProfile as any).linkedFranchisees)) {
    (userProfile as any).linkedFranchisees.forEach((item: any) => {
      if (typeof item === 'string' && item.trim()) {
        userFranchiseeNames.add(item.trim().toLowerCase());
      } else if (typeof item === 'object' && item !== null) {
        if (item.franchiseeName && typeof item.franchiseeName === 'string' && item.franchiseeName.trim()) {
          userFranchiseeNames.add(item.franchiseeName.trim().toLowerCase());
        }
        if (item.name && typeof item.name === 'string' && item.name.trim()) {
          userFranchiseeNames.add(item.name.trim().toLowerCase());
        }
        if (item.franchiseeId !== undefined && item.franchiseeId !== null && String(item.franchiseeId).trim()) {
          userFranchiseeIds.add(String(item.franchiseeId).trim().toLowerCase());
        }
        if (item.franchiseeInternalId !== undefined && item.franchiseeInternalId !== null && String(item.franchiseeInternalId).trim()) {
          userFranchiseeIds.add(String(item.franchiseeInternalId).trim().toLowerCase());
        }
      }
    });
  }

  // Lead franchisee details
  const rawLeadFranchiseeName = lead.franchisee || (lead as any).franchiseeName || (lead as any).franchisee_name || '';
  const leadFranchiseeName = rawLeadFranchiseeName ? String(rawLeadFranchiseeName).trim().toLowerCase() : '';
  const leadFranchiseeId = lead.franchisee_id || (lead as any).franchiseeId || (lead as any).franchiseeInternalId
    ? String(lead.franchisee_id || (lead as any).franchiseeId || (lead as any).franchiseeInternalId).trim().toLowerCase()
    : '';

  // 1. Check Franchisee Name match
  if (leadFranchiseeName) {
    if (userFranchiseeNames.has(leadFranchiseeName) || userFranchiseeIds.has(leadFranchiseeName)) {
      return true;
    }
  }

  // 2. Check Franchisee ID match
  if (leadFranchiseeId) {
    if (userFranchiseeIds.has(leadFranchiseeId) || userFranchiseeNames.has(leadFranchiseeId)) {
      return true;
    }
  }

  // 3. Check array of linkedFranchisees on lead
  if (Array.isArray((lead as any).linkedFranchisees)) {
    const hasLinkedMatch = (lead as any).linkedFranchisees.some((item: any) => {
      if (typeof item === 'string' && item.trim()) {
        const norm = item.trim().toLowerCase();
        return userFranchiseeNames.has(norm) || userFranchiseeIds.has(norm);
      } else if (typeof item === 'object' && item !== null) {
        const nameNorm = (item.franchiseeName || item.name || '').toString().trim().toLowerCase();
        const idNorm = (item.franchiseeId || item.franchiseeInternalId || item.id || '').toString().trim().toLowerCase();
        return (nameNorm && (userFranchiseeNames.has(nameNorm) || userFranchiseeIds.has(nameNorm))) ||
          (idNorm && (userFranchiseeIds.has(idNorm) || userFranchiseeNames.has(idNorm)));
      }
      return false;
    });
    if (hasLinkedMatch) return true;
  }

  // 4. Check direct user assignment / creation
  const userDisplayName = (userProfile.displayName || '').trim().toLowerCase();
  const userEmail = (userProfile.email || '').trim().toLowerCase();
  const userUid = (userProfile.uid || '').trim().toLowerCase();
  const userName = [userProfile.firstName, userProfile.lastName].filter(Boolean).join(' ').trim().toLowerCase();

  const isUserIdentity = (val?: string | null) => {
    if (!val) return false;
    const norm = val.trim().toLowerCase();
    return Boolean(
      norm && (
        norm === userDisplayName ||
        norm === userEmail ||
        norm === userUid ||
        (userName && norm === userName)
      )
    );
  };

  if (
    isUserIdentity(lead.salesRepAssigned) ||
    isUserIdentity(lead.dialerAssigned) ||
    isUserIdentity(lead.fieldRepAssigned) ||
    isUserIdentity(lead.accountManagerAssigned) ||
    isUserIdentity((lead as any).assignedTo) ||
    isUserIdentity((lead as any).createdBy) ||
    isUserIdentity((lead as any).createdByName)
  ) {
    return true;
  }

  return false;
}

export function isSignedCustomer(lead?: Partial<Lead> | null): boolean {
  if (!lead) return false;
  const status = (lead.status || '').toString().toLowerCase().trim();
  const customerStatus = (lead.customerStatus || '').toString().toLowerCase().trim();
  const isCompany = Boolean((lead as any).isCompany);

  return (
    isCompany ||
    customerStatus === 'signed' ||
    customerStatus === 'signed customer' ||
    customerStatus === 'won' ||
    customerStatus === 'customer' ||
    status === 'signed' ||
    status === 'signed customer' ||
    status === 'won' ||
    status === 'customer'
  );
}

export function isLostCustomerOrLead(lead?: Partial<Lead> | null): boolean {
  if (!lead) return false;
  const status = (lead.status || '').toString().toLowerCase().trim();
  const customerStatus = (lead.customerStatus || '').toString().toLowerCase().trim();
  const outcome = ((lead as any).outcome || (lead as any).lastOutcome || '').toString().toLowerCase().trim();

  const isLost = (s: string) =>
    s === 'lost' ||
    s === 'lost customer' ||
    s === 'customer lost' ||
    s === 'lor' ||
    s.includes('lost') ||
    s.includes('lor') ||
    s === 'unqualified' ||
    s === 'email brush off' ||
    s === 'out of territory' ||
    s.includes('cancelled') ||
    s.includes('cancellation');

  return isLost(status) || isLost(customerStatus) || (outcome ? isLost(outcome) : false);
}

/**
 * Checks if a company or lead has a status of signed or won.
 * Returns true if status or customerStatus is 'signed' or 'won' (or standard variants like 'signed customer', 'closed won', 'won customer'),
 * and false if the status is lost, cancelled, new, or any other status.
 */
export function isSignedOrWonCompany(leadOrCompany?: Partial<Lead> | null): boolean {
  if (!leadOrCompany) return false;
  if (isLostCustomerOrLead(leadOrCompany)) return false;

  const status = (leadOrCompany.status || '').toString().toLowerCase().trim();
  const customerStatus = (leadOrCompany.customerStatus || '').toString().toLowerCase().trim();

  const isWonOrSigned = (s: string) =>
    s === 'signed' ||
    s === 'won' ||
    s === 'signed customer' ||
    s === 'closed won' ||
    s === 'won customer';

  return isWonOrSigned(status) || isWonOrSigned(customerStatus);
}


export function canChangeFranchisee(
  lead: Partial<Lead> | null | undefined,
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;

  const role = userProfile.activeRole || userProfile.role || '';
  const roleLower = role.toLowerCase().trim();
  const isStrictAdmin =
    isSuperAdmin ||
    roleLower === 'admin' ||
    roleLower === 'superadmin' ||
    roleLower === 'marketing specialist';

  // For signed customers, ONLY users with role as 'admin' or 'superadmin' (or isSuperAdmin) can change franchisee
  if (isSignedCustomer(lead)) {
    return isStrictAdmin;
  }

  // For unsigned prospects, dialers ('user') cannot change franchisee
  if (roleLower === 'user' || roleLower === 'dialer' || roleLower === 'dialers') {
    return false;
  }

  return true;
}

export function canSyncLocalMileFranchisee(
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (isSuperAdmin) return true;
  if (!userProfile) return false;
  if ((userProfile as any).isSuperAdmin) return true;

  const role = userProfile.activeRole || userProfile.role || '';
  const roleLower = role.toLowerCase().trim();
  return (
    roleLower === 'admin' ||
    roleLower === 'superadmin' ||
    roleLower === 'super user' ||
    roleLower === 'outbound admin' ||
    roleLower === 'data admin' ||
    roleLower === 'operations'
  );
}

export function isDialerRole(
  userProfile?: UserProfile | null,
  isSuperAdmin: boolean = false
): boolean {
  if (isSuperAdmin) return false;
  if (!userProfile) return false;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return false;

  const roleLower = (userProfile.activeRole || userProfile.role || '').toLowerCase().trim();
  const dialerRoles = ['user', 'dialer', 'dialers', 'lead gen', 'lead_gen', 'leadgen', 'outbound rep'];
  return dialerRoles.includes(roleLower);
}

export function isOutboundLead(lead?: Partial<Lead> | null): boolean {
  if (!lead) return false;
  const bucket = (lead.bucket || (lead.fieldSales ? 'field_sales' : 'outbound')).toLowerCase().trim();
  return bucket === 'outbound';
}

export function isDefaultCustomerInvoicingFranchisee(
  userProfile?: UserProfile | Partial<UserProfile> | null
): boolean {
  if (!userProfile) return false;

  const emailLower = (userProfile.email || '').toLowerCase().trim();
  if (
    emailLower &&
    ALLOWED_CUSTOMER_INVOICING_EMAILS.some((e) => e.toLowerCase().trim() === emailLower)
  ) {
    return true;
  }

  const candidateNames: string[] = [];
  if (userProfile.franchisee) {
    candidateNames.push(String(userProfile.franchisee).toLowerCase().trim());
  }
  if (Array.isArray(userProfile.linkedFranchisees)) {
    userProfile.linkedFranchisees.forEach((item: any) => {
      if (typeof item === 'string' && item.trim()) {
        candidateNames.push(item.toLowerCase().trim());
      } else if (item && typeof item === 'object') {
        const name = item.franchiseeName || item.name;
        if (name && typeof name === 'string' && name.trim()) {
          candidateNames.push(name.toLowerCase().trim());
        }
      }
    });
  }

  return candidateNames.some((franName) =>
    ALLOWED_CUSTOMER_INVOICING_FRANCHISEES.some(
      (allowed) => franName === allowed || franName.includes(allowed)
    )
  );
}

export function hasFranchiseeCustomerInvoicingAccess(
  userProfile?: UserProfile | Partial<UserProfile> | null
): boolean {
  if (!userProfile) return false;
  if (typeof userProfile.customerInvoicingAccess === 'boolean') {
    return userProfile.customerInvoicingAccess;
  }
  return isDefaultCustomerInvoicingFranchisee(userProfile);
}

export function canAccessCustomerInvoicing(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid)) return false;
  if (!userProfile) return false;
  if (isSuperAdmin) return true;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;
  if (userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) return true;

  const roleLower = (userProfile.activeRole || userProfile.defaultRole || userProfile.role || '')
    .toLowerCase()
    .trim();
  const internalAllowedRoles = [
    'admin',
    'superadmin',
    'finance',
    'debt management',
    'finance manager',
    'finanace manager',
  ];

  if (internalAllowedRoles.includes(roleLower)) return true;

  const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
    String(r).toLowerCase().trim()
  );
  if (assignedRoles.some((r) => internalAllowedRoles.includes(r))) {
    return true;
  }

  if (isFranchiseeRole(userProfile)) {
    return hasFranchiseeCustomerInvoicingAccess(userProfile);
  }

  return false;
}

export function canManageSpecialCustomers(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin) return true;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;

  const role = userProfile.activeRole || userProfile.role || '';
  const roleLower = role.toLowerCase().trim();
  const adminRoles = [
    'admin',
    'superadmin',
    'super user',
    'outbound admin',
    'lead gen admin',
    'operations',
    'operations manager',
  ];

  if (adminRoles.includes(roleLower)) {
    return true;
  }

  const assignedRoles = (userProfile.assignedRoles || []).map(r => String(r).toLowerCase().trim());
  if (assignedRoles.some(r => adminRoles.includes(r))) {
    return true;
  }

  return false;
}

export function canDeleteCustomerInvoice(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid)) return false;
  if (!userProfile) return false;
  if (isSuperAdmin) return true;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;
  if (userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) return true;

  const roleLower = (userProfile.activeRole || userProfile.defaultRole || userProfile.role || '')
    .toLowerCase()
    .trim();
  const allowedAdminRoles = ['admin', 'superadmin', 'super user'];

  if (allowedAdminRoles.includes(roleLower)) {
    return true;
  }

  const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
    String(r).toLowerCase().trim()
  );
  if (assignedRoles.some((r) => allowedAdminRoles.includes(r))) {
    return true;
  }

  return false;
}

/**
 * Determines whether a user can edit company invoicing rules and custom fuel surcharge rates
 * on the company profile page.
 * Strictly restricted to Admin, Super Admin, and Finance roles.
 * Franchisees cannot edit the fuel surcharge rate or invoicing rules.
 */
export function canEditCompanyInvoicingAndFuelRules(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;

  const activeRoleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  // Franchisees can never edit the fuel surcharge rate or invoicing rules from the company profile
  if (activeRoleLower === 'franchisee' || activeRoleLower.includes('franchisee')) {
    return false;
  }

  if (!activeRoleLower && isFranchiseeRole(userProfile)) {
    return false;
  }

  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super user',
    'finance',
    'debt management',
    'finance manager',
    'finanace manager',
  ];

  if (allowedRoles.includes(activeRoleLower)) {
    return true;
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  return false;
}

export const canManageCompanyInvoicingRules = canEditCompanyInvoicingAndFuelRules;

/**
 * Determines whether a user (SuperAdmin, Admin, Finance, or Finance Manager)
 * can edit a locked customer invoice after monthly invoicing is marked complete.
 * - SuperAdmins can edit any locked invoice.
 * - Finance, Finance Managers, and Admins can edit locked invoices for Head Office
 *   (company-owned) franchisees.
 * - Franchisee roles (including role-switched users) are never allowed to edit locked invoices.
 */
export function canEditLockedHeadOfficeInvoice(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  isHeadOfficeOwned: boolean = false
): boolean {
  if (!userProfile) return false;

  const activeRoleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  if (activeRoleLower === 'franchisee' || activeRoleLower.includes('franchisee')) {
    return false;
  }

  if (!activeRoleLower && isFranchiseeRole(userProfile)) {
    return false;
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) ||
    ['superadmin', 'super admin', 'super user'].includes(activeRoleLower)
  ) {
    return true;
  }

  if (!isHeadOfficeOwned) {
    return false;
  }

  const headOfficeEditorRoles = [
    'admin',
    'finance',
    'finance manager',
    'finanace manager',
  ];

  if (headOfficeEditorRoles.includes(activeRoleLower)) {
    return true;
  }

  if (!userProfile.activeRole) {
    const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
      String(r).toLowerCase().trim()
    );
    if (assignedRoles.some((r) => headOfficeEditorRoles.includes(r))) {
      return true;
    }
  }

  return false;
}

/**
 * Determines whether a user can directly deactivate or reactivate a customer in RTA (ShipMate).
 * Strictly restricted to Admin, SuperAdmin, and Finance team roles.
 */
export const canManageRtaCustomerStatus = canEditCompanyInvoicingAndFuelRules;

/**
 * Determines whether a user has permission to access and manage Customer Run Schedules.
 * Allowed roles: Operations, Operations Manager, Admin, SuperAdmin, and Franchisee.
 */
export function canManageRunSchedules(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;
  if (isSuperAdmin) return true;
  if ((userProfile as any)?.superAdmin || (userProfile as any)?.isSuperAdmin) return true;
  if (userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) return true;

  const roleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super user',
    'operations',
    'operations manager',
    'franchisee',
  ];

  if (allowedRoles.includes(roleLower) || roleLower.includes('operations')) {
    return true;
  }

  const assignedRoles = (userProfile.assignedRoles || []).map((r) =>
    String(r).toLowerCase().trim()
  );
  if (
    assignedRoles.some(
      (r) => allowedRoles.includes(r) || r.includes('operations')
    )
  ) {
    return true;
  }

  return false;
}

/**
 * Determines whether a user can create or modify the run schedule for a specific customer.
 * - Operations, Operations Manager, Admin, SuperAdmin: can manage any customer's run schedule.
 * - Franchisee: strictly restricted to customers linked to their own franchisee account(s) via `canFranchiseeAccessLead`.
 */
export function canManageCustomerRunSchedule(
  customer: Lead | null | undefined,
  userProfile: UserProfile | null | undefined,
  isSuperAdmin: boolean = false
): boolean {
  if (!customer || !userProfile) return false;
  if (!canManageRunSchedules(userProfile, isSuperAdmin)) return false;

  const activeRoleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  // Internal Admin, SuperAdmin, and Operations roles can manage all customers
  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid)) ||
    activeRoleLower === 'admin' ||
    activeRoleLower === 'superadmin' ||
    activeRoleLower === 'super admin' ||
    activeRoleLower === 'super user' ||
    activeRoleLower === 'operations' ||
    activeRoleLower === 'operations manager' ||
    activeRoleLower.includes('operations')
  ) {
    return true;
  }

  // Franchisee role: must own / be linked to this customer
  if (activeRoleLower === 'franchisee' || isFranchiseeRole(userProfile)) {
    return canFranchiseeAccessLead(customer, userProfile);
  }

  return false;
}

/**
 * Resolves the currently active franchisee { id, name } for a logged-in Franchisee user,
 * respecting the global FranchiseeSwitcher selection (`activeFranchiseeId` / `franchisee`).
 */
export function getActiveFranchiseeForUser(
  userProfile?: Partial<UserProfile> | null
): { id: string; name: string } {
  if (!userProfile) return { id: '', name: '' };

  const linkedList = Array.isArray(userProfile.linkedFranchisees)
    ? userProfile.linkedFranchisees.filter(
      (f: any) => f && (f.franchiseeName || f.name || f.franchiseeId)
    )
    : [];

  if (linkedList.length > 0) {
    const targetId = String(
      (userProfile as any).activeFranchiseeId ||
      userProfile.franchiseeId ||
      userProfile.franchiseeInternalId ||
      ''
    ).trim();
    const targetName = String(userProfile.franchisee || '').trim().toLowerCase();
    const matched =
      (targetId
        ? linkedList.find((f: any) => String(f.franchiseeId || '').trim() === targetId)
        : undefined) ||
      (targetName
        ? linkedList.find(
          (f: any) =>
            String(f.franchiseeName || f.name || '')
              .trim()
              .toLowerCase() === targetName
        )
        : undefined) ||
      linkedList.find((f: any) => f.isDefault) ||
      linkedList[0];

    if (matched) {
      return {
        id: String((matched as any).franchiseeId || targetId || '').trim(),
        name: String(
          (matched as any).franchiseeName ||
          (matched as any).name ||
          userProfile.franchisee ||
          ''
        ).trim(),
      };
    }
  }

  return {
    id: String(
      (userProfile as any).activeFranchiseeId ||
      userProfile.franchiseeId ||
      userProfile.franchiseeInternalId ||
      ''
    ).trim(),
    name: String(userProfile.franchisee || '').trim(),
  };
}

/**
 * Strictly checks whether a customer / company record belongs to the logged-in Franchisee user's
 * active franchisee (or linked franchisee if no single active franchisee is narrowed).
 * Excludes unlinked / unassigned records and customers belonging to other franchisees.
 */
export function isCustomerLinkedToLoggedInFranchisee(
  customer:
    | Partial<Lead>
    | {
      franchisee?: string | null;
      franchiseeName?: string | null;
      franchisee_name?: string | null;
      franchisee_id?: string | number | null;
      franchiseeId?: string | number | null;
      franchiseeInternalId?: string | number | null;
      linkedFranchisees?: any[];
    }
    | null
    | undefined,
  userProfile: Partial<UserProfile> | null | undefined
): boolean {
  if (!userProfile) return false;
  if (!isFranchiseeRole(userProfile)) return true;
  if (!customer) return false;

  const rawFranName = String(
    (customer as any).franchisee ||
    (customer as any).franchiseeName ||
    (customer as any).franchisee_name ||
    ''
  ).trim();
  const normFranName = rawFranName.toLowerCase();
  const rawFranId = String(
    (customer as any).franchisee_id ||
    (customer as any).franchiseeId ||
    (customer as any).franchiseeInternalId ||
    ''
  ).trim();
  const normFranId = rawFranId.toLowerCase();

  const isUnassignedName =
    !normFranName ||
    normFranName === 'unassigned' ||
    normFranName === 'unlinked' ||
    normFranName === 'none' ||
    normFranName === 'n/a';

  if (isUnassignedName && !normFranId && !Array.isArray((customer as any).linkedFranchisees)) {
    return false;
  }

  const activeFran = getActiveFranchiseeForUser(userProfile);
  const activeFranNameNorm = activeFran.name.toLowerCase();
  const activeFranIdNorm = activeFran.id.toLowerCase();

  // If the user has an active franchisee resolved, scope strictly to that active franchisee
  if (activeFranNameNorm || activeFranIdNorm) {
    const scopedProfile: UserProfile = {
      ...(userProfile as UserProfile),
      role: (userProfile.role as any) || 'Franchisee',
      activeRole: 'Franchisee',
      franchisee: activeFran.name || userProfile.franchisee,
      franchiseeId: activeFran.id || userProfile.franchiseeId,
      franchiseeInternalId: activeFran.id || userProfile.franchiseeInternalId,
      linkedFranchisees: activeFran.name
        ? [
          {
            franchiseeId: activeFran.id,
            franchiseeName: activeFran.name,
            relationship: 'owner',
          },
        ]
        : undefined,
      linkedFranchiseeIds: activeFran.id ? [activeFran.id] : undefined,
    };

    if (activeFranNameNorm && !isUnassignedName) {
      if (normFranName === activeFranNameNorm) return true;
    }
    if (activeFranIdNorm && normFranId) {
      if (normFranId === activeFranIdNorm) return true;
    }

    // If customer has a different explicit franchisee name, reject it
    if (activeFranNameNorm && !isUnassignedName && normFranName !== activeFranNameNorm) {
      // Only allow if linkedFranchisees on customer explicitly contains the active franchisee
      if (Array.isArray((customer as any).linkedFranchisees)) {
        return canFranchiseeAccessLead(customer as Lead, scopedProfile);
      }
      return false;
    }

    return canFranchiseeAccessLead(customer as Lead, scopedProfile);
  }

  return canFranchiseeAccessLead(customer as Lead, userProfile as UserProfile);
}

/**
 * Checks whether a user is authorized to view and use the Invoices & Credits workbench (/admin/invoices).
 * Restricted strictly to Admin, Superadmin, Finance, Finance Manager, and Debt Management,
 * and explicitly excludes EXCLUDED_ACCOUNTING_UIDS (e.g. a543AEr3TcaHyj4c1Gh0fJoQ6UB2).
 */
export function canAccessInvoicesAndCredits(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance',
    'finance manager',
    'finance_manager',
    'finanace manager',
    'debt management',
    'debt_management',
    'debt-management',
  ];

  return hasRoleBasedAccountingAccess(
    allowedRoles,
    NON_ACCOUNTING_SWITCHED_ROLES,
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Checks whether a user is authorized to access the Monthly Invoicing Completion page
 * (/admin/invoicing-completion).
 * Restricted strictly to Admin, Superadmin, Finance, and Finance Manager roles,
 * and explicitly excludes EXCLUDED_ACCOUNTING_UIDS.
 */
export function canAccessInvoicingCompletion(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance',
    'finance manager',
    'finance_manager',
    'finanace manager',
  ];

  return hasRoleBasedAccountingAccess(
    allowedRoles,
    NON_ACCOUNTING_SWITCHED_ROLES,
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

export const PARENT_ACCOUNT_CREATOR_ROLES = [
  'admin',
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
  'finance',
  'finance manager',
  'finance_manager',
  'finanace manager',
  'debt management',
  'debt_management',
  'debt-management',
];

/**
 * Checks whether a user is authorized to create Parent Shell Companies
 * (no services required, synced to NetSuite, placed directly into Signed status).
 * Restricted to Finance, Finance Manager, Debt Management, Admins, and Superadmins.
 */
export function canCreateParentAccount(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  return hasRoleBasedAccountingAccess(
    PARENT_ACCOUNT_CREATOR_ROLES,
    NON_ACCOUNTING_SWITCHED_ROLES,
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Strictly checks whether a user is authorized to access the Accounting & Franchisee Billing pages
 * (/admin/financial-dashboard, /admin/accounting, /admin/services).
 * Restricted strictly to Admins, SuperAdmins, and Finance Managers.
 */
export const EXCLUDED_ACCOUNTING_UIDS = ['a543AEr3TcaHyj4c1Gh0fJoQ6UB2'];

/**
 * Returns true if the user is explicitly excluded from finance/accounting,
 * restricted admin settings, and partner modules.
 */
export function isExcludedAccountingUser(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  fallbackUid?: string | null
): boolean {
  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const emailLower = String(userProfile?.email || '').trim().toLowerCase();
  return (
    (Boolean(uid) && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  );
}

const NON_ACCOUNTING_SWITCHED_ROLES = [
  'user',
  'dialer',
  'dialers',
  'franchisee',
  'field sales',
  'field sales admin',
  'account manager',
  'account managers',
  'sales manager',
  'customer success',
  'customer service',
  'marketing manager',
  'marketing specialist',
  'lead gen',
  'lead gen admin',
  'operations',
  'operations manager',
  'outbound admin',
];

function hasRoleBasedAccountingAccess(
  allowedRoles: string[],
  excludedSwitchedRoles: string[],
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid)) {
    return false;
  }

  if (!userProfile && !isSuperAdmin) return false;

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  // If the user has switched to a specific non-allowed role, enforce activeRole
  if (activeRoleLower) {
    if (allowedRoles.includes(activeRoleLower)) {
      return true;
    }
    if (excludedSwitchedRoles.includes(activeRoleLower)) {
      return false;
    }
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile?.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];

  return assignedRoles.some((r) => allowedRoles.includes(r));
}

export function canAccessAccountingAndFinance(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedAccountingRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
    'finance',
    'debt management',
  ];

  return hasRoleBasedAccountingAccess(
    allowedAccountingRoles,
    NON_ACCOUNTING_SWITCHED_ROLES,
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Checks whether a user is authorized to access the Invoicing Catalog pages
 * (/admin/services, /admin/products, /admin/surcharges-fees, /admin/non-customer-items).
 * Explicitly excludes 'Finance' and 'Debt Management' roles.
 */
export function canAccessInvoicingCatalog(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedCatalogRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
  ];

  return hasRoleBasedAccountingAccess(
    allowedCatalogRoles,
    [...NON_ACCOUNTING_SWITCHED_ROLES, 'finance', 'debt management'],
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Checks whether a user is authorized to access the Franchisee Commission Reporting page.
 * Authorized for Finance Managers, Admins, SuperAdmins, AND Franchisees (who view their own commission).
 */
export function canAccessFranchiseeCommission(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (!userProfile && !isSuperAdmin) return false;

  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const emailLower = String(userProfile?.email || '').trim().toLowerCase();
  if (
    (uid && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  ) {
    return false;
  }

  // Check if authorized under Finance & Accounting
  if (canAccessAccountingAndFinance(userProfile, isSuperAdmin, fallbackUid)) {
    return true;
  }

  // Check if Franchisee role or linked to a franchise territory
  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  if (
    activeRoleLower === 'franchisee' ||
    isFranchiseeRole(userProfile) ||
    Boolean(userProfile?.franchiseeId || (userProfile as any)?.franchiseeInternalId)
  ) {
    return hasFranchiseeCustomerInvoicingAccess(userProfile);
  }

  return false;
}

/**
 * Checks whether a user is authorized to access the Financial Management Reporting page.
 * Authorized for Finance, Managers (Sales, Account, Marketing, Operations, Finance, etc.),
 * Admins, SuperAdmins, and Franchisees with Customer Invoicing enabled.
 */
export function canAccessFinancialReporting(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid)) {
    return false;
  }

  if (
    canAccessAccountingAndFinance(userProfile, isSuperAdmin, fallbackUid) ||
    canAccessFranchiseeCommission(userProfile, isSuperAdmin, fallbackUid)
  ) {
    return true;
  }

  if (!userProfile) return false;

  const activeRoleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  // If actively switched to Franchisee role, rely on franchisee commission/invoicing checks above
  if (activeRoleLower === 'franchisee' || activeRoleLower.includes('franchisee')) {
    return false;
  }

  const isManagerOrOperationsRoleToken = (r: string) =>
    r === 'manager' || r.includes('manager') || r === 'am' || r === 'operations';

  if (activeRoleLower && isManagerOrOperationsRoleToken(activeRoleLower)) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];

  return assignedRoles.some(isManagerOrOperationsRoleToken);
}

/**
 * Strictly checks whether a user is authorized to view, create, edit, delete,
 * or import Customer Invoicing Templates.
 * Restricted strictly to Finance, Finance Managers, Admins, and SuperAdmins.
 * Franchisees, Debt Management, and other roles are never permitted.
 */
export function canManageInvoiceTemplates(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
    'finance',
  ];

  return hasRoleBasedAccountingAccess(
    allowedRoles,
    [...NON_ACCOUNTING_SWITCHED_ROLES, 'debt management'],
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Strictly checks whether a user is authorized to bulk import Customer Invoicing Templates via CSV.
 * Restricted strictly to Admins, SuperAdmins, Finance, and Finance Managers.
 * Franchisees and other roles are never permitted.
 */
export function canManageInvoiceTemplatesImport(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  return canManageInvoiceTemplates(userProfile, isSuperAdmin, fallbackUid);
}

/**
 * Checks whether a user can filter by and view the Invoice Creation Date column
 * on the Customer Invoicing page.
 * Restricted to Admins, SuperAdmins, Finance, and Finance Managers.
 */
export function canViewInvoiceCreationDate(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
    'finance',
  ];

  return hasRoleBasedAccountingAccess(
    allowedRoles,
    [...NON_ACCOUNTING_SWITCHED_ROLES, 'debt management'],
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Checks whether a user can access the Invoice Rate Changes audit page (/admin/invoice-rate-changes).
 * Restricted strictly to Admin, SuperAdmin, Finance, and Finance Manager roles.
 */
export function canAccessInvoiceRateChanges(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
    'finance',
  ];

  return hasRoleBasedAccountingAccess(
    allowedRoles,
    [...NON_ACCOUNTING_SWITCHED_ROLES, 'debt management'],
    userProfile,
    isSuperAdmin,
    fallbackUid
  );
}

/**
 * Checks whether a user is authorized to access Ask Prospect+ (Workbench & Chatbot).
 * Released to all authenticated users EXCEPT Franchisees (including role-switched or impersonated Franchisees).
 */
export function canAccessAskProspectPlus(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile) return false;

  const activeRoleLower = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .trim();

  // Explicitly block Franchisees (even if a SuperAdmin has switched their activeRole to Franchisee)
  if (
    activeRoleLower === 'franchisee' ||
    activeRoleLower.includes('franchisee') ||
    (!activeRoleLower && isFranchiseeRole(userProfile))
  ) {
    return false;
  }

  // All other authenticated internal roles (or SuperAdmins not in Franchisee role) have access
  if (activeRoleLower.length > 0 || isSuperAdmin) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim()).filter(Boolean)
    : [];

  if (assignedRoles.length > 0) {
    return !assignedRoles.every((r) => r === 'franchisee' || r.includes('franchisee'));
  }

  return Boolean(userProfile.uid || userProfile.email);
}

/**
 * Checks whether a user is authorized to access the Debt Management System.
 * Accessible strictly to: Superadmins, Admins, Finance Manager, and Finance.
 * All other roles are strictly excluded.
 */
export function canAccessAccountsEnquiriesReporting(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (isSuperAdmin || Boolean((userProfile as any)?.superAdmin) || Boolean((userProfile as any)?.isSuperAdmin)) {
    return true;
  }
  if (!userProfile) return false;

  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
    'customer success',
    'customer_success',
    'marketing manager',
    'marketing_manager',
    'sales manager',
    'sales_manager',
  ];

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  if (activeRoleLower) {
    return allowedRoles.includes(activeRoleLower);
  }

  const assignedRoles = Array.isArray((userProfile as any)?.assignedRoles)
    ? (userProfile as any).assignedRoles
    : [];

  return assignedRoles.some((r: any) =>
    allowedRoles.includes(String(r).toLowerCase().trim())
  );
}

/**
 * Checks whether a user is authorized to manage (create, rename, or toggle)
 * Accounts Invoice Enquiry Types.
 * Restricted strictly to Admins (including SuperAdmins) and Finance Managers.
 */
export function canManageAccountsEnquiryTypes(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin)
  ) {
    return true;
  }
  if (!userProfile) return false;

  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
  ];

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  if (activeRoleLower) {
    return allowedRoles.includes(activeRoleLower);
  }

  const assignedRoles = Array.isArray((userProfile as any)?.assignedRoles)
    ? (userProfile as any).assignedRoles
    : [];

  return assignedRoles.some((r: any) =>
    allowedRoles.includes(String(r).toLowerCase().trim())
  );
}

/**
 * Checks whether a user is authorized to delete an Accounts Enquiry.
 * Restricted strictly to Admins and SuperAdmins.
 */
export function canDeleteAccountsEnquiry(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  const uid = String(userProfile?.uid || '').trim();
  if (
    isSuperAdmin ||
    (uid && SUPER_ADMIN_UIDS.includes(uid)) ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin)
  ) {
    return true;
  }
  if (!userProfile) return false;

  const allowedRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
  ];

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  if (activeRoleLower) {
    return allowedRoles.includes(activeRoleLower);
  }

  const assignedRoles = Array.isArray((userProfile as any)?.assignedRoles)
    ? (userProfile as any).assignedRoles
    : [];

  return assignedRoles.some((r: any) =>
    allowedRoles.includes(String(r).toLowerCase().trim())
  );
}

export function canAccessDebtManagement(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const emailLower = String(userProfile?.email || '').trim().toLowerCase();

  if (
    (uid && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  ) {
    return false;
  }

  if (!userProfile && !isSuperAdmin) return false;

  const allowedDebtRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
    'finance',
    'debt management',
  ];

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  // If activeRole is set, strictly enforce it
  if (activeRoleLower) {
    if (allowedDebtRoles.includes(activeRoleLower)) {
      return true;
    }
    return false;
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile?.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];

  return assignedRoles.some((r) => allowedDebtRoles.includes(r));
}

/**
 * Checks whether a user can manage debt workload allocations (Round-Robin Even Split).
 * Restricted strictly to Finance Managers, Admins, and SuperAdmins.
 */
export function canManageDebtAllocations(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid)) return false;
  if (!userProfile && !isSuperAdmin) return false;

  const managerRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
  ];

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  if (activeRoleLower) {
    return managerRoles.includes(activeRoleLower);
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile?.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];

  return assignedRoles.some((r) => managerRoles.includes(r));
}

/**
 * Checks whether a user is authorized to access the Debt & Collections Executive Reporting page.
 * Restricted strictly to Admins, SuperAdmins, and Finance Managers (excludes regular Finance/debtor staff and all other roles).
 */
export function canAccessDebtReporting(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const emailLower = String(userProfile?.email || '').trim().toLowerCase();

  if (
    (uid && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  ) {
    return false;
  }

  return canManageDebtAllocations(userProfile, isSuperAdmin, fallbackUid);
}

/**
 * Checks whether a user is authorized to access the Missing Fuel Surcharge Invoices page.
 * Restricted strictly to Admins, SuperAdmins, and Finance Managers.
 */
export function canAccessMissingFuelSurcharge(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const emailLower = String(userProfile?.email || '').trim().toLowerCase();

  if (
    (uid && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  ) {
    return false;
  }

  return canManageDebtAllocations(userProfile, isSuperAdmin, fallbackUid);
}

/**
 * Checks whether a user can view the Customer Invoicing Catalog (Services & Products).
 * Restricted to Admins, SuperAdmins, Finance Managers, and Finance.
 */
export function canViewInvoicingCatalog(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  return canAccessAccountingAndFinance(userProfile, isSuperAdmin, fallbackUid);
}

/**
 * Strictly checks whether a user has permission to CREATE, EDIT, or DELETE
 * items in the Invoicing Catalog (Services & Products), update prices, or adjust commission rates.
 * Restricted strictly to Admins, SuperAdmins, and Finance Managers.
 * Users with only the 'finance' role have read-only visibility.
 */
export function canManageInvoicingCatalog(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const emailLower = String(userProfile?.email || '').trim().toLowerCase();
  if (
    (uid && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  ) {
    return false;
  }

  if (!userProfile && !isSuperAdmin) return false;

  const catalogManagerRoles = [
    'admin',
    'superadmin',
    'super admin',
    'super_admin',
    'super user',
    'finance manager',
    'finanace manager',
  ];

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  // If user has actively switched roles, enforce active role
  if (activeRoleLower) {
    if (catalogManagerRoles.includes(activeRoleLower)) {
      return true;
    }
    // Explicit non-manager roles (including 'finance', which is read-only)
    return false;
  }

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(uid && SUPER_ADMIN_UIDS.includes(uid))
  ) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];

  return assignedRoles.some((r) => catalogManagerRoles.includes(r));
}

/**
 * Checks whether a user is authorized to access Menu & Page Access settings (/admin/settings/roles).
 */
export function canAccessMenuAndPageAccess(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid) || isMarketingSpecialistRole(userProfile)) return false;
  return Boolean(isSuperAdmin || userProfile?.activeRole === 'admin');
}

/**
 * Checks whether a user is authorized to access AM Leave Settings (/admin/settings/am-leave).
 */
export function canAccessAmLeaveSettings(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid) || isMarketingSpecialistRole(userProfile)) return false;
  return Boolean(isSuperAdmin || userProfile?.activeRole === 'Sales Manager');
}

/**
 * Checks whether a user is authorized to access AM Calendars (/admin/settings/am-calendar).
 */
export function canAccessAmCalendars(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid) || isMarketingSpecialistRole(userProfile)) return false;
  return Boolean(isSuperAdmin);
}

/**
 * Checks whether a user is authorized to access Locations Import (/admin/locations/import).
 */
export function canAccessLocationsImport(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (isExcludedAccountingUser(userProfile, fallbackUid) || isMarketingSpecialistRole(userProfile)) return false;
  return Boolean(isSuperAdmin || userProfile?.activeRole === 'admin');
}

/**
 * Checks whether a user is allowed to access Partners pages (/lpo-leads, /lpo-opportunities, /lpo-reporting, /admin/import-lpos).
 * Access is governed by the role access matrix and per-user overrides in Menu Links & Page Access.
 */
export function canAccessPartnersPages(
  _userProfile?: UserProfile | Partial<UserProfile> | null,
  _fallbackUid?: string | null
): boolean {
  return true;
}

/**
 * Returns true when the user's active/effective role is 'Marketing Specialist'.
 */
export function isMarketingSpecialistRole(
  userProfile?: UserProfile | Partial<UserProfile> | null
): boolean {
  if (!userProfile) return false;
  const active = String(
    userProfile.activeRole || userProfile.defaultRole || userProfile.role || ''
  )
    .toLowerCase()
    .replace(/_/g, ' ')
    .trim();
  if (active) {
    return active === 'marketing specialist';
  }
  const assigned = Array.isArray(userProfile.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().replace(/_/g, ' ').trim())
    : [];
  return assigned.includes('marketing specialist');
}

const PROTECTED_ADMIN_OR_MANAGER_ROLES = [
  'admin',
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
  'sales manager',
  'marketing manager',
  'finance manager',
  'finanace manager',
  'operations manager',
  'account manager',
  'account managers',
  'field sales admin',
  'outbound admin',
  'lead gen admin',
  'data admin',
];

function isProtectedAdminOrManagerToken(roleValue: unknown): boolean {
  const normalized = String(roleValue || '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .trim();
  if (!normalized) return false;
  return (
    PROTECTED_ADMIN_OR_MANAGER_ROLES.includes(normalized) ||
    normalized.includes('admin') ||
    normalized.includes('manager') ||
    normalized.startsWith('super')
  );
}

/**
 * Returns true if the target user holds any Admin or Manager role (active, default, primary, or assigned)
 * or is in SUPER_ADMIN_UIDS.
 */
export function isTargetAdminOrManager(
  targetUser?: UserProfile | Partial<UserProfile> | null
): boolean {
  if (!targetUser) return false;
  if (targetUser.uid && SUPER_ADMIN_UIDS.includes(targetUser.uid)) return true;
  if ((targetUser as any).isSuperAdmin || (targetUser as any).superAdmin) return true;

  const candidates: unknown[] = [
    targetUser.activeRole,
    targetUser.defaultRole,
    targetUser.role,
    ...(Array.isArray(targetUser.assignedRoles) ? targetUser.assignedRoles : []),
  ];
  return candidates.some(isProtectedAdminOrManagerToken);
}

/**
 * Checks whether the actor can edit/manage a target user in User & Role Settings (/admin/settings).
 * Marketing Specialists (and excluded UIDs like a543AEr3TcaHyj4c1Gh0fJoQ6UB2) cannot modify
 * their own account or any Admin / Manager account.
 */
export function canManageUserInSettings(
  actorProfile?: UserProfile | Partial<UserProfile> | null,
  targetUser?: UserProfile | Partial<UserProfile> | null,
  fallbackActorUid?: string | null
): boolean {
  if (!actorProfile && !fallbackActorUid) return false;
  const actorUid = String(actorProfile?.uid || fallbackActorUid || '').trim();
  const isScopedActor =
    isMarketingSpecialistRole(actorProfile) ||
    isExcludedAccountingUser(actorProfile, actorUid);

  if (!isScopedActor) return true;
  if (!targetUser) return false;

  if (actorUid && targetUser.uid && actorUid === targetUser.uid) {
    return false;
  }
  if (isTargetAdminOrManager(targetUser)) {
    return false;
  }
  return true;
}

const RESTRICTED_DATA_MANAGEMENT_TOOL_IDS = [
  'daily-report-recipients',
  'bulk-delete-companies',
  'delete-lpo-leads',
  'delete-tickets',
];

/**
 * Checks whether the user can access a specific Data Management (/admin/data) tool.
 * Blocks Marketing Specialists (and excluded UIDs) from Daily Report Email Management,
 * Bulk Delete Signed Customers, Delete LPO Leads, and Delete Support Tickets.
 */
export function canAccessDataManagementTool(
  toolId: string,
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  const isRestrictedUser =
    isMarketingSpecialistRole(userProfile) ||
    isExcludedAccountingUser(userProfile, fallbackUid);

  if (isRestrictedUser && RESTRICTED_DATA_MANAGEMENT_TOOL_IDS.includes(toolId)) {
    return false;
  }
  return Boolean(userProfile || isSuperAdmin);
}

export type ExportDomain =
  | 'finance_invoicing_debt'
  | 'sales_leads_reporting'
  | 'marketing_scans'
  | 'tickets'
  | 'franchisee_operations_directory'
  | 'admin_users_login_report'
  | 'run_schedules'
  | 'tasks'
  | 'account_management_customer_success';

const SUPERADMIN_ROLE_TOKENS = [
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
];

const ADMIN_ROLE_TOKENS = ['admin'];

const MANAGER_ROLE_TOKENS = [
  'marketing manager',
  'sales manager',
  'finance manager',
  'finanace manager',
  'operations manager',
];

const UNRESTRICTED_EXPORT_ROLES = [
  ...ADMIN_ROLE_TOKENS,
  ...SUPERADMIN_ROLE_TOKENS,
  ...MANAGER_ROLE_TOKENS,
];

export const EXPORT_DOMAIN_ALLOWED_ROLES: Record<ExportDomain, string[]> = {
  finance_invoicing_debt: [
    ...UNRESTRICTED_EXPORT_ROLES,
    'franchisee',
  ],
  sales_leads_reporting: [...UNRESTRICTED_EXPORT_ROLES],
  marketing_scans: [...UNRESTRICTED_EXPORT_ROLES],
  tickets: [
    ...UNRESTRICTED_EXPORT_ROLES,
    'customer service',
  ],
  franchisee_operations_directory: [
    ...UNRESTRICTED_EXPORT_ROLES,
    'operations',
  ],
  admin_users_login_report: [...UNRESTRICTED_EXPORT_ROLES],
  run_schedules: [
    ...UNRESTRICTED_EXPORT_ROLES,
    'operations',
  ],
  tasks: [...UNRESTRICTED_EXPORT_ROLES],
  account_management_customer_success: [...UNRESTRICTED_EXPORT_ROLES],
};

export const EXPORT_DOMAIN_LABELS: Record<ExportDomain, string> = {
  finance_invoicing_debt:
    'Admins, SuperAdmins, Managers, and Franchisees',
  sales_leads_reporting:
    'Admins, SuperAdmins, and Managers',
  marketing_scans: 'Admins, SuperAdmins, and Managers',
  tickets: 'Admins, SuperAdmins, Managers, and Customer Service',
  franchisee_operations_directory:
    'Admins, SuperAdmins, Managers, and Operations',
  admin_users_login_report: 'Admins, SuperAdmins, and Managers',
  run_schedules: 'Admins, SuperAdmins, Managers, and Operations',
  tasks: 'Admins, SuperAdmins, and Managers',
  account_management_customer_success:
    'Admins, SuperAdmins, and Managers',
};

/**
 * Checks whether a user is authorized to directly export data for the given domain.
 * Respects `activeRole || defaultRole || role` first when present so role-switching
 * behaves accurately, then falls back to SuperAdmin status and `assignedRoles`.
 */
export function canExportForDomain(
  domain: ExportDomain,
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false,
  fallbackUid?: string | null
): boolean {
  if (!userProfile && !isSuperAdmin) return false;

  if (
    Array.isArray(userProfile?.grantedExportDomains) &&
    userProfile.grantedExportDomains.includes(domain)
  ) {
    return true;
  }

  const allowedRoles = EXPORT_DOMAIN_ALLOWED_ROLES[domain];
  const uid = String(userProfile?.uid || fallbackUid || '').trim();
  const isExplicitSuperAdmin =
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(uid && SUPER_ADMIN_UIDS.includes(uid));

  const activeRoleLower = String(
    userProfile?.activeRole || userProfile?.defaultRole || userProfile?.role || ''
  )
    .toLowerCase()
    .trim();

  // If the user has an active/default role set, enforce it strictly
  if (activeRoleLower) {
    if (allowedRoles.includes(activeRoleLower)) {
      return true;
    }
    if (
      domain === 'finance_invoicing_debt' &&
      (activeRoleLower === 'franchisee' ||
        activeRoleLower.includes('franchisee') ||
        (isFranchiseeRole(userProfile) &&
          !NON_ACCOUNTING_SWITCHED_ROLES.includes(activeRoleLower)))
    ) {
      return true;
    }
    // If switched to a non-allowed role (even if superadmin), enforce the active role
    return false;
  }

  if (isExplicitSuperAdmin) {
    return true;
  }

  if (domain === 'finance_invoicing_debt' && isFranchiseeRole(userProfile)) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];

  return assignedRoles.some((r) => allowedRoles.includes(r));
}

const INVOICE_PDF_EXEMPT_ROLES = [
  'admin',
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
  'finance manager',
  'finanace manager',
];

const INVOICE_PDF_MANAGER_ROLES = [
  ...INVOICE_PDF_EXEMPT_ROLES,
  'sales manager',
  'operations manager',
  'marketing manager',
  'account manager',
  'account managers',
];

/**
 * Checks whether a user can download or print customer invoices as PDF without requesting manager approval.
 * Exempt roles: admin, superadmin, super admin, super_admin, super user, finance manager.
 * Also returns true if a manager has granted the user persistent ("always") PDF download permission.
 */
export function canDownloadInvoicePdfWithoutApproval(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile && !isSuperAdmin) return false;
  if ((userProfile as any)?.invoicePdfDownloadAlwaysAllowed === true) return true;

  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile?.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  const activeRoleLower = String(userProfile?.activeRole || '').toLowerCase().trim();
  if (activeRoleLower) {
    return INVOICE_PDF_EXEMPT_ROLES.includes(activeRoleLower);
  }

  const primaryRoleLower = String(
    userProfile?.defaultRole || userProfile?.role || ''
  ).toLowerCase().trim();
  if (primaryRoleLower && INVOICE_PDF_EXEMPT_ROLES.includes(primaryRoleLower)) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];
  return assignedRoles.some((r) => INVOICE_PDF_EXEMPT_ROLES.includes(r));
}

/**
 * Checks whether a user is a manager who can approve or reject invoice PDF download requests.
 * Includes admins, superadmins, finance manager, sales manager, operations manager,
 * marketing manager, account manager, or any role ending in "manager".
 */
export function isInvoicePdfManager(
  userProfile?: UserProfile | Partial<UserProfile> | null,
  isSuperAdmin: boolean = false
): boolean {
  if (!userProfile && !isSuperAdmin) return false;
  if (
    isSuperAdmin ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    Boolean(userProfile?.uid && SUPER_ADMIN_UIDS.includes(userProfile.uid))
  ) {
    return true;
  }

  const matchesManager = (r: string) =>
    INVOICE_PDF_MANAGER_ROLES.includes(r) || r.endsWith(' manager') || r.endsWith(' managers');

  const activeRoleLower = String(userProfile?.activeRole || '').toLowerCase().trim();
  if (activeRoleLower) {
    return matchesManager(activeRoleLower);
  }

  const primaryRoleLower = String(
    userProfile?.defaultRole || userProfile?.role || ''
  ).toLowerCase().trim();
  if (primaryRoleLower && matchesManager(primaryRoleLower)) {
    return true;
  }

  const assignedRoles = Array.isArray(userProfile?.assignedRoles)
    ? userProfile.assignedRoles.map((r) => String(r).toLowerCase().trim())
    : [];
  return assignedRoles.some(matchesManager);
}












