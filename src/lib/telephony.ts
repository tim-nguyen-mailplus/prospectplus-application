import type { UserProfile, TelephonyProviderType } from '@/lib/types';
import { normalizeToE164AU } from '@/lib/phone-utils';

/**
 * Returns a human-readable label for a telephony provider.
 */
export function getTelephonyProviderLabel(
  provider?: TelephonyProviderType | string | null
): string {
  switch (provider) {
    case '8x8':
      return '8x8 Work';
    case 'dialpad':
      return 'Dialpad';
    // AirCall licenses suspended:
    // case 'aircall':
    //   return 'AirCall';
    case 'aircall':
      return 'Legacy Telephony';
    case 'telcode':
    default:
      return 'Telcode';
  }
}

/**
 * Resolves the telephony provider for a recorded Call activity based on its
 * stored `telephonyProvider` or `notes`, falling back to the provided default.
 */
export function resolveActivityCallProvider(
  item: { telephonyProvider?: string | null; notes?: string | null },
  fallbackProvider: TelephonyProviderType = '8x8'
): TelephonyProviderType {
  const raw = String(item.telephonyProvider || '').trim().toLowerCase();
  if (raw === '8x8') return '8x8';
  if (raw === 'dialpad') return 'dialpad';
  if (raw === 'telcode') return 'telcode';
  if (raw === 'aircall') return 'aircall';

  const notes = String(item.notes || '').toLowerCase();
  if (notes.includes('8x8')) return '8x8';
  if (notes.includes('dialpad')) return 'dialpad';
  if (notes.includes('telcode')) return 'telcode';

  return fallbackProvider === 'aircall' || fallbackProvider === 'telcode' ? '8x8' : fallbackProvider;
}

/**
 * Resolves the effective telephony provider for a specific user,
 * taking into account their individual preference override and falling back
 * to the system global default.
 */
export function resolveUserTelephonyProvider(
  user?: Partial<UserProfile> | null,
  globalDefault: TelephonyProviderType = '8x8'
): TelephonyProviderType {
  const safeDefault: TelephonyProviderType =
    globalDefault === 'aircall' || globalDefault === 'telcode' ? '8x8' : globalDefault;
  if (
    user?.preferredTelephonyProvider &&
    user.preferredTelephonyProvider !== 'default' &&
    user.preferredTelephonyProvider !== 'aircall' &&
    user.preferredTelephonyProvider !== 'telcode'
  ) {
    return user.preferredTelephonyProvider;
  }
  return safeDefault;
}

/**
 * Returns the human-readable mobile app name for a telephony provider.
 */
export function getMobileAppLabel(
  provider?: TelephonyProviderType | string | null
): string {
  switch (provider) {
    case 'dialpad':
      return 'Dialpad';
    case 'telcode':
      return 'Pulse';
    case '8x8':
    case 'aircall':
    default:
      return '8x8 Work';
  }
}

/**
 * Returns the active dialer URI based on the user's preferred telephony provider
 * or explicit provider.
 */
export function getDialerUri(
  phoneNumber: string,
  providerOrUser?: TelephonyProviderType | Partial<UserProfile> | null,
  globalDefault: TelephonyProviderType = '8x8'
): string {
  if (!phoneNumber) return '';
  const cleanDigits = phoneNumber.trim().replace(/[^\d+]/g, '');

  const safeDefault: TelephonyProviderType =
    globalDefault === 'aircall' || globalDefault === 'telcode' ? '8x8' : globalDefault;
  let provider: TelephonyProviderType = safeDefault;
  if (typeof providerOrUser === 'string') {
    provider =
      providerOrUser === 'aircall' || providerOrUser === 'telcode' ? safeDefault : providerOrUser;
  } else if (providerOrUser && typeof providerOrUser === 'object') {
    provider = resolveUserTelephonyProvider(providerOrUser, safeDefault);
  }

  if (provider === 'dialpad') {
    return `dialpad:${cleanDigits}`;
  }
  // AirCall licenses suspended / Telcode hidden for now:
  // if (provider === 'aircall') return `aircall:${cleanDigits}`;
  // if (provider === 'telcode') return `telcode:${cleanDigits}`;
  const e164 = normalizeToE164AU(phoneNumber) || cleanDigits;
  return `callto://${e164}`;
}

/**
 * Returns the mobile deep-link URI so scanning on iOS/Android opens the
 * 8x8 Work or Dialpad mobile app directly with the number pre-filled.
 */
export function getMobileDialerUri(
  phoneNumber: string,
  providerOrUser?: TelephonyProviderType | Partial<UserProfile> | null,
  globalDefault: TelephonyProviderType = '8x8'
): string {
  if (!phoneNumber) return '';
  const cleanDigits = phoneNumber.trim().replace(/[^\d+]/g, '');
  if (!cleanDigits || cleanDigits === '+') return '';

  const safeDefault: TelephonyProviderType =
    globalDefault === 'aircall' || globalDefault === 'telcode' ? '8x8' : globalDefault;
  let provider: TelephonyProviderType = safeDefault;
  if (typeof providerOrUser === 'string') {
    provider =
      providerOrUser === 'aircall' || providerOrUser === 'telcode' ? safeDefault : providerOrUser;
  } else if (providerOrUser && typeof providerOrUser === 'object') {
    provider = resolveUserTelephonyProvider(providerOrUser, safeDefault);
  }

  if (provider === 'dialpad') {
    return `dialpad:${cleanDigits}`;
  }
  const e164 = normalizeToE164AU(phoneNumber) || cleanDigits;
  return `callto://${e164}`;
}

/**
 * Builds an HTTPS bridge URL for QR codes so scanning with any phone camera
 * opens the mobile call page, logs call intent / triggers click-to-dial, and
 * preserves entity & source context (company, lead, franchisee, CS request,
 * account enquiry, or ticket) for call logging and 8x8 CDR correlation.
 */
export function getMobileCallBridgeUrl(params: {
  phoneNumber: string;
  origin?: string;
  recipientName?: string;
  entityCollection?: 'companies' | 'leads' | 'franchisees' | 'operators';
  entityId?: string;
  contactType?: 'contact' | 'operator' | 'franchisee' | 'company';
  sourceLabel?: string;
  csRequestId?: string;
  enquiryId?: string;
  ticketId?: string;
  linkedCompanyId?: string;
  callTargetType?: string;
  franchiseeId?: string;
  franchiseeName?: string;
}): string {
  const cleanDigits = params.phoneNumber.trim().replace(/[^\d+]/g, '');
  if (!cleanDigits || cleanDigits === '+') return '';

  const origin =
    params.origin ||
    (typeof window !== 'undefined' ? window.location.origin : '');
  if (!origin) return '';

  const url = new URL('/call/mobile', origin);
  url.searchParams.set('to', cleanDigits);
  if (params.recipientName?.trim()) {
    url.searchParams.set('name', params.recipientName.trim());
  }
  if (params.entityCollection) {
    url.searchParams.set('entityCollection', params.entityCollection);
  }
  if (params.entityId?.trim()) {
    url.searchParams.set('entityId', params.entityId.trim());
  }
  if (params.contactType) {
    url.searchParams.set('contactType', params.contactType);
  }
  if (params.sourceLabel?.trim()) {
    url.searchParams.set('sourceLabel', params.sourceLabel.trim());
  }
  if (params.csRequestId?.trim()) {
    url.searchParams.set('csRequestId', params.csRequestId.trim());
  }
  if (params.enquiryId?.trim()) {
    url.searchParams.set('enquiryId', params.enquiryId.trim());
  }
  if (params.ticketId?.trim()) {
    url.searchParams.set('ticketId', params.ticketId.trim());
  }
  if (params.linkedCompanyId?.trim()) {
    url.searchParams.set('linkedCompanyId', params.linkedCompanyId.trim());
  }
  if (params.callTargetType?.trim()) {
    url.searchParams.set('callTargetType', params.callTargetType.trim());
  }
  if (params.franchiseeId?.trim()) {
    url.searchParams.set('franchiseeId', params.franchiseeId.trim());
  }
  if (params.franchiseeName?.trim()) {
    url.searchParams.set('franchiseeName', params.franchiseeName.trim());
  }
  return url.toString();
}

/**
 * Resolves the phone number for a rep/account manager dynamically.
 * Prioritizes the phone number corresponding to the rep's preferred provider,
 * falling back to the alternative provider or standard mobile/phone.
 */
export function getRepresentativePhoneNumber(
  user: Partial<UserProfile> | null | undefined,
  globalDefault: TelephonyProviderType = '8x8'
): string {
  if (!user) return '';

  const effectiveProvider = resolveUserTelephonyProvider(user, globalDefault);

  if (effectiveProvider === '8x8') {
    return (
      user.eightByEightPhoneNumber ||
      user.telcodePhoneNumber ||
      user.dialpadPhoneNumber ||
      user.mobileNumber ||
      user.phoneNumber ||
      ''
    );
  }

  if (effectiveProvider === 'dialpad') {
    return (
      user.dialpadPhoneNumber ||
      user.telcodePhoneNumber ||
      // user.aircallPhoneNumber || // AirCall suspended
      user.mobileNumber ||
      user.phoneNumber ||
      ''
    );
  }

  return (
    user.telcodePhoneNumber ||
    user.dialpadPhoneNumber ||
    // user.aircallPhoneNumber || // AirCall suspended
    user.mobileNumber ||
    user.phoneNumber ||
    ''
  );
}

export interface OutboundCallTargetMetadata {
  contactName?: string;
  contactType?: 'contact' | 'operator' | 'franchisee' | 'company';
  description?: string;
  entityCollection?: string;
  entityId?: string;
  sourceLabel?: string;
  csRequestId?: string;
  enquiryId?: string;
  ticketId?: string;
  linkedCompanyId?: string;
  callTargetType?: string;
  franchiseeId?: string;
  franchiseeName?: string;
}

/**
 * Initiates an outbound call.
 * - For Telcode with a configured `telcodeUserId` (extension), triggers Telcode's REST click-to-dial endpoint (`POST /api/telcode/outbound-call`).
 * - When `target` has `contactType` of `'contact' | 'operator' | 'franchisee'` and `contactName`, syncs to Telcode's address book.
 * - Otherwise opens the native application URI protocol (`aircall:` / `dialpad:` / `telcode:`).
 */
export function initiateOutboundCall(
  phoneNumber: string,
  providerOrUser?: TelephonyProviderType | Partial<UserProfile> | null,
  globalDefault: TelephonyProviderType = '8x8',
  target?: OutboundCallTargetMetadata
): void {
  if (typeof window === 'undefined' || !phoneNumber) return;

  const safeDefault: TelephonyProviderType =
    globalDefault === 'aircall' || globalDefault === 'telcode' ? '8x8' : globalDefault;
  const provider =
    typeof providerOrUser === 'string'
      ? (providerOrUser === 'aircall' || providerOrUser === 'telcode' ? safeDefault : providerOrUser)
      : resolveUserTelephonyProvider(providerOrUser, safeDefault);

  if (provider === '8x8') {
    const e164 = normalizeToE164AU(phoneNumber);
    if (!e164) return;

    void import('@/lib/auth-fetch')
      .then(({ authFetch }) =>
        authFetch('/api/calls/intent', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            crmRecordId: target?.entityId || '',
            entityCollection: target?.entityCollection || 'leads',
            customerPhone: e164,
            ...(target?.sourceLabel ? { sourceLabel: target.sourceLabel } : {}),
            ...(target?.csRequestId ? { csRequestId: target.csRequestId } : {}),
            ...(target?.enquiryId ? { enquiryId: target.enquiryId } : {}),
            ...(target?.ticketId ? { ticketId: target.ticketId } : {}),
            ...(target?.linkedCompanyId ? { linkedCompanyId: target.linkedCompanyId } : {}),
            ...(target?.contactName ? { contactName: target.contactName } : {}),
            ...(target?.contactType ? { contactType: target.contactType } : {}),
            ...(target?.callTargetType ? { callTargetType: target.callTargetType } : {}),
            ...(target?.franchiseeId ? { franchiseeId: target.franchiseeId } : {}),
            ...(target?.franchiseeName ? { franchiseeName: target.franchiseeName } : {}),
          }),
        })
      )
      .catch((err) => {
        console.error('[8x8 Click-to-Dial] Failed to log call intent:', err);
      });

    window.location.href = `callto://${e164}`;
    return;
  }

  /* Telcode hidden for now:
  const extension =
    providerOrUser && typeof providerOrUser === 'object'
      ? String(providerOrUser.telcodeUserId || '').trim()
      : '';
  if (provider === 'telcode' && extension) {
    ...
  }
  */

  const uri = getDialerUri(phoneNumber, providerOrUser, safeDefault);
  if (uri) {
    window.open(uri, '_self');
  }
}

/**
 * Builds a standardized initiated Call activity payload so that any click-to-call
 * across the application creates a consistent Call activity for reporting and
 * Telcode/Dialpad webhook correlation.
 */
export function buildInitiatedCallActivity(
  phoneNumber: string,
  user?: Partial<UserProfile> | { displayName?: string | null; email?: string | null } | null,
  options?: {
    author?: string;
    email?: string;
    sourceLabel?: string;
    contextLabel?: string;
    globalDefault?: TelephonyProviderType;
    callTargetType?: 'customer' | 'franchisee' | 'operator' | string;
    franchiseeId?: string;
    franchiseeName?: string;
    relatedCompanyId?: string;
    relatedCompanyName?: string;
  }
) {
  const provider = resolveUserTelephonyProvider(
    user as Partial<UserProfile> | null | undefined,
    options?.globalDefault || '8x8'
  );
  const providerLabel = getTelephonyProviderLabel(provider);
  const author =
    options?.author ||
    (user as any)?.displayName ||
    (user && 'firstName' in user && user.firstName
      ? `${user.firstName} ${(user as any).lastName || ''}`.trim()
      : undefined) ||
    user?.email ||
    'System';
  const email = options?.email || user?.email || undefined;
  const label = options?.sourceLabel || options?.contextLabel;
  const suffix = label ? ` (${label})` : '';
  const targetPrefix =
    options?.callTargetType === 'franchisee' && options?.franchiseeName
      ? `Franchisee ${options.franchiseeName} (${phoneNumber})`
      : phoneNumber;

  return {
    type: 'Call' as const,
    date: new Date().toISOString(),
    direction: 'outbound' as const,
    notes: `Initiated call to ${targetPrefix} via ${providerLabel} app.${suffix}`,
    author,
    ...(email ? { email } : {}),
    telephonyProvider: provider,
    telephonyStatus: 'initiated' as const,
    // AirCall licenses suspended:
    // ...(provider === 'aircall' ? { aircallStatus: 'initiated' as const } : {}),
    phoneNumber,
    ...(options?.callTargetType ? { callTargetType: options.callTargetType } : {}),
    ...(options?.franchiseeId ? { franchiseeId: options.franchiseeId } : {}),
    ...(options?.franchiseeName ? { franchiseeName: options.franchiseeName } : {}),
    ...(options?.relatedCompanyId ? { relatedCompanyId: options.relatedCompanyId } : {}),
    ...(options?.relatedCompanyName ? { relatedCompanyName: options.relatedCompanyName } : {}),
  };
}

/**
 * Returns true if the current user is allowed to unlink or reassign a call:
 * - Admins / SuperAdmins can unlink or reassign any call.
 * - Non-admin users can only unlink or reassign calls made by them.
 */
export function canManageCallLink(
  userProfile: Partial<UserProfile> | Record<string, any> | null | undefined,
  call: {
    email?: string | null;
    userEmail?: string | null;
    author?: string | null;
    createdBy?: string | null;
    userId?: string | null;
  } | null | undefined,
  options?: {
    isSuperAdmin?: boolean;
    authEmail?: string | null;
    authUid?: string | null;
    activeRoleOverride?: string | null;
  }
): boolean {
  if (!call) return false;

  const roleRaw = String(
    options?.activeRoleOverride ||
    (userProfile as any)?.activeRole ||
    (userProfile as any)?.role ||
    ''
  )
    .trim()
    .toLowerCase();

  const isAdmin =
    Boolean(options?.isSuperAdmin) ||
    Boolean((userProfile as any)?.superAdmin) ||
    Boolean((userProfile as any)?.isSuperAdmin) ||
    roleRaw === 'admin' ||
    roleRaw === 'superadmin' ||
    roleRaw === 'super admin';

  if (isAdmin) return true;

  const callerIdentities = new Set<string>();
  const addId = (val: unknown) => {
    if (typeof val === 'string' && val.trim()) {
      callerIdentities.add(val.trim().toLowerCase());
    }
  };

  addId(options?.authEmail);
  addId(options?.authUid);
  addId((userProfile as any)?.email);
  addId((userProfile as any)?.uid);
  addId((userProfile as any)?.displayName);
  const fullName = [(userProfile as any)?.firstName, (userProfile as any)?.lastName]
    .filter(Boolean)
    .join(' ')
    .trim();
  addId(fullName);

  if (callerIdentities.size === 0) return false;

  const callOwners = [
    call.email,
    call.userEmail,
    call.author,
    call.createdBy,
    call.userId,
  ]
    .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
    .filter(Boolean);

  return callOwners.some((owner) => callerIdentities.has(owner));
}

