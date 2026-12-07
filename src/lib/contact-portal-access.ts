import { updateContactInLead } from '@/services/firebase';
import { initiateLocalMileTrial } from '@/services/netsuite-localmile-proxy';
import type { Contact } from '@/lib/types';

export interface ProvisionShipMateParams {
  parentId: string;
  parentType: 'leads' | 'companies';
  contactId: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  userName?: string;
  userEmail?: string;
}

export interface ProvisionShipMateResult {
  success: boolean;
  updates?: Partial<Contact>;
  error?: string;
}

/**
 * Provisions ShipMate portal access for a contact via `/api/contacts/grant-shipmate-access`.
 */
export async function provisionShipMateAccess(
  params: ProvisionShipMateParams
): Promise<ProvisionShipMateResult> {
  const cleanEmail = params.email.trim();
  if (!cleanEmail) {
    return { success: false, error: 'Contact email is required for ShipMate access.' };
  }

  try {
    const res = await fetch('/api/contacts/grant-shipmate-access', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parentId: params.parentId,
        parentType: params.parentType,
        contactId: params.contactId,
        firstName: params.firstName,
        lastName: params.lastName,
        email: cleanEmail,
        phone: params.phone || '',
        userName: params.userName || '',
        userEmail: params.userEmail || '',
      }),
    });

    const data = await res.json();
    if (!res.ok || data?.error) {
      return {
        success: false,
        error: data?.error || `ShipMate API failed with status ${res.status}`,
      };
    }

    return {
      success: true,
      updates: {
        accessToShipMate: data.accessToShipMate ?? 'yes',
        accountActivated: data.accountActivated ?? false,
        createPasswordEmailSent: data.createPasswordEmailSent ?? true,
        shipmateStatus: data.shipmateStatus ?? 'Password Sent',
        shipmateGrantedAt: data.shipmateGrantedAt,
        shipmateCheckedAt: data.shipmateCheckedAt,
      },
    };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Failed to call ShipMate provisioning API.',
    };
  }
}

export interface ProvisionLocalMileParams {
  leadId: string;
  collectionName: 'leads' | 'companies';
  contactId: string;
  firstName?: string;
  lastName?: string;
  email: string;
  phone?: string;
  userName?: string;
  userEmail?: string;
}

export interface ProvisionLocalMileResult {
  success: boolean;
  updates?: Partial<Contact>;
  error?: string;
}

/**
 * Provisions LocalMile portal access for a contact via `initiateLocalMileTrial`
 * and stores the generated auth link and security code on the contact document.
 */
export async function provisionLocalMileAccess(
  params: ProvisionLocalMileParams
): Promise<ProvisionLocalMileResult> {
  const cleanEmail = params.email.trim();
  if (!cleanEmail) {
    return { success: false, error: 'Contact email is required for LocalMile access.' };
  }

  try {
    const result = await initiateLocalMileTrial({
      leadId: params.leadId,
      contactFirstName: params.firstName,
      contactLastName: params.lastName,
      contactEmail: cleanEmail,
      contactPhone: params.phone,
      userEmail: params.userEmail,
      userName: params.userName,
    });

    if (!result.success) {
      return {
        success: false,
        error: result.message || 'Failed to provision LocalMile access.',
      };
    }

    const updates: Partial<Contact> = {
      accessToLocalMile: 'yes',
      ...(result.localMilePlusAuthLink ? { localMilePlusAuthLink: result.localMilePlusAuthLink } : {}),
      ...(result.securityCode ? { securityCode: result.securityCode } : {}),
    };

    if (params.contactId && result.localMilePlusAuthLink && result.securityCode) {
      await updateContactInLead(params.leadId, params.contactId, updates, params.collectionName);
    }

    return { success: true, updates };
  } catch (err: any) {
    return {
      success: false,
      error: err?.message || 'Failed to call LocalMile provisioning API.',
    };
  }
}
