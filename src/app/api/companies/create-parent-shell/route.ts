import { NextRequest, NextResponse } from 'next/server';
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { requireUser } from '@/lib/api-auth';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import {
  PARENT_ACCOUNT_CREATOR_ROLES,
  canCreateParentAccount,
} from '@/lib/lead-permissions';
import { sendNewLeadToNetSuite } from '@/services/netsuite';
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy';
import { getSydneyISOString } from '@/lib/utils';

export const dynamic = 'force-dynamic';

export interface CreateParentShellDeps {
  db?: ReturnType<typeof getFirestore>;
  requireUserFn?: typeof requireUser;
  sendNewLeadToNetSuiteFn?: typeof sendNewLeadToNetSuite;
  sendFieldSalesOutcomeToNetSuiteFn?: typeof sendFieldSalesOutcomeToNetSuite;
  waitMs?: number;
}

function cleanString(val: unknown): string {
  return typeof val === 'string' ? val.trim() : '';
}

export async function createParentShellHandler(
  req: NextRequest,
  deps: CreateParentShellDeps = {}
) {
  const requireUserFn = deps.requireUserFn || requireUser;
  const sendNewLeadFn = deps.sendNewLeadToNetSuiteFn || sendNewLeadToNetSuite;
  const sendOutcomeFn = deps.sendFieldSalesOutcomeToNetSuiteFn || sendFieldSalesOutcomeToNetSuite;
  const waitMs = deps.waitMs ?? 800;

  try {
    const authResult = await requireUserFn(req, {
      allowedRoles: PARENT_ACCOUNT_CREATOR_ROLES,
      actionKey: 'create_parent_shell',
    });

    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }

    const authUser = authResult.user;
    const isSuperAdmin = SUPER_ADMIN_UIDS.includes(authUser.uid);
    if (!canCreateParentAccount(authUser.userProfile, isSuperAdmin, authUser.uid)) {
      return NextResponse.json(
        {
          success: false,
          error: 'Forbidden',
          message:
            'Only Finance, Finance Manager, Debt Management, Admin, and Superadmin users can create parent shell companies.',
        },
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return NextResponse.json(
        { success: false, error: 'Invalid JSON request body.' },
        { status: 400 }
      );
    }

    const companyName = cleanString(body.companyName);
    if (!companyName) {
      return NextResponse.json(
        { success: false, error: 'Company name is required.' },
        { status: 400 }
      );
    }

    const abn = cleanString(body.abn);
    const customerPhone = cleanString(body.customerPhone);
    const customerServiceEmail = cleanString(body.customerServiceEmail);
    const websiteUrl = cleanString(body.websiteUrl);
    const industryCategory = cleanString(body.industryCategory);
    const notes = cleanString(body.notes);

    const rawAddress = (body.address && typeof body.address === 'object' ? body.address : {}) as Record<
      string,
      unknown
    >;
    const address = {
      street: cleanString(rawAddress.street || body.street),
      address1: cleanString(rawAddress.address1 || body.address1),
      city: cleanString(rawAddress.city || body.city),
      state: cleanString(rawAddress.state || body.state),
      zip: cleanString(rawAddress.zip || body.zip),
      country: cleanString(rawAddress.country) || 'Australia',
    };

    const rawContact = (body.contact && typeof body.contact === 'object' ? body.contact : {}) as Record<
      string,
      unknown
    >;
    const contact = {
      firstName: cleanString(rawContact.firstName),
      lastName: cleanString(rawContact.lastName),
      email: cleanString(rawContact.email),
      phone: cleanString(rawContact.phone),
      title: cleanString(rawContact.title),
    };

    const rawFranchiseeId = cleanString(body.franchiseeInternalId || body.franchisee);
    const rawFranchiseeName = cleanString(body.franchiseeName);
    const franchiseeInternalId =
      !rawFranchiseeId || rawFranchiseeId === 'MailPlus Pty Ltd' || rawFranchiseeId === 'UNASSIGNED'
        ? '435'
        : rawFranchiseeId;
    const franchiseeName = rawFranchiseeName || 'MailPlus Pty Ltd';

    const actorName =
      cleanString(authUser.userProfile?.displayName) ||
      `${cleanString(authUser.userProfile?.firstName)} ${cleanString(authUser.userProfile?.lastName)}`.trim() ||
      authUser.email ||
      'System';

    const resolvedSalesRep =
      cleanString(body.salesRepAssigned) ||
      cleanString(body.accountManagerAssigned) ||
      actorName;
    const resolvedAccountManager =
      cleanString(body.accountManagerAssigned) || resolvedSalesRep;

    const initialNotes =
      notes ||
      `Parent shell company created in ProspectPlus by ${actorName} (no services required, direct Signed status).`;

    // 1. Create record in NetSuite via Script 2194
    const nsPayload = {
      companyName,
      websiteUrl: websiteUrl || undefined,
      customerPhone: customerPhone || undefined,
      customerServiceEmail: customerServiceEmail || undefined,
      abn: abn || undefined,
      industryCategory: industryCategory || undefined,
      campaign: 'Parent Shell Account',
      leadSource: 'ProspectPlus',
      bucket: 'multisite',
      isParentLead: true,
      address,
      contact:
        contact.firstName || contact.lastName || contact.email || contact.phone
          ? contact
          : undefined,
      franchiseeInternalId,
      franchiseeName,
      salesRepAssigned: resolvedSalesRep,
      initialNotes,
    };

    const nsResult = await sendNewLeadFn(nsPayload as any);
    if (!nsResult?.success || !nsResult?.leadId) {
      return NextResponse.json(
        {
          success: false,
          error: nsResult?.message || 'Failed to create parent company in NetSuite.',
        },
        { status: 502 }
      );
    }

    const netSuiteId = String(nsResult.leadId).trim();
    const warnings: string[] = [];

    // 2. Immediately transition NetSuite entity to CUSTOMER - Signed via Script 2514
    let netsuiteSignUpSynced = false;
    try {
      const nsOutcomeRes = await sendOutcomeFn({
        leadId: netSuiteId,
        outcome: 'Sign Up',
        linkedSalesRep: resolvedSalesRep || 'Unassigned',
        processedBy: actorName,
      });
      if (nsOutcomeRes?.success) {
        netsuiteSignUpSynced = true;
      } else {
        warnings.push(
          `Parent company created in NetSuite (ID: ${netSuiteId}), but immediate Sign Up status sync returned: ${nsOutcomeRes?.message || 'Unknown error'}`
        );
      }
    } catch (outcomeErr: any) {
      warnings.push(
        `Parent company created in NetSuite (ID: ${netSuiteId}), but immediate Sign Up status sync failed: ${outcomeErr?.message || 'Unexpected error'}`
      );
    }

    const db = deps.db || getFirestore(adminApp);
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }

    const leadRef = db.collection('leads').doc(netSuiteId);
    const companyRef = db.collection('companies').doc(netSuiteId);

    // Preserve any NetSuite-written fields on leads/{netSuiteId}
    let existingLeadData: Record<string, any> = {};
    try {
      const existingSnap = await leadRef.get();
      if (existingSnap.exists) {
        existingLeadData = existingSnap.data() || {};
      }
    } catch (readErr) {
      console.warn('[create-parent-shell] Could not read back lead after NetSuite sync:', readErr);
    }

    const nowIso = getSydneyISOString();
    const salesRecordInternalId =
      nsResult.salesRecordInternalId || existingLeadData.salesRecordInternalId || null;
    const customerEntityId =
      existingLeadData.customerEntityId || existingLeadData.entityId || null;

    const sharedFields: Record<string, any> = {
      id: netSuiteId,
      internalid: netSuiteId,
      internalId: netSuiteId,
      netsuiteId: netSuiteId,
      prospectPlusId: netSuiteId,
      ...(salesRecordInternalId ? { salesRecordInternalId } : {}),
      ...(customerEntityId ? { customerEntityId } : {}),
      companyName,
      abn: abn || '',
      customerPhone: customerPhone || '',
      customerServiceEmail: customerServiceEmail || '',
      websiteUrl: websiteUrl || '',
      industryCategory: industryCategory || '',
      address,
      street: address.street,
      address1: address.address1,
      city: address.city,
      state: address.state,
      zip: address.zip,
      franchisee: franchiseeName,
      franchiseeName,
      franchiseeInternalId,
      franchisee_id: franchiseeInternalId,
      salesRepAssigned: resolvedSalesRep,
      accountManagerAssigned: resolvedAccountManager,
      bucket: 'multisite',
      campaign: 'Parent Shell Account',
      leadSource: 'ProspectPlus',
      status: 'Won',
      customerStatus: 'Signed',
      netsuiteLeadStatus: 'CUSTOMER - Signed',
      isParent: true,
      isParentLead: true,
      isParentShell: true,
      accountType: 'parent',
      services: [],
      servicesAndRates: [],
      syncedWithNetSuite: true,
      netsuiteSignUpSynced,
      convertedToCompanyAt: nowIso,
      createdByUid: authUser.uid,
      createdByName: actorName,
      createdByEmail: authUser.email || null,
      updatedAt: nowIso,
    };

    if (!existingLeadData.createdAt) {
      sharedFields.createdAt = nowIso;
    }

    const companyPayload: Record<string, any> = {
      ...sharedFields,
      isCompany: true,
      createdAt: existingLeadData.createdAt || nowIso,
    };

    await Promise.all([
      leadRef.set(sharedFields, { merge: true }),
      companyRef.set(companyPayload, { merge: true }),
    ]);

    const hasContact = Boolean(
      contact.firstName || contact.lastName || contact.email || contact.phone
    );
    if (hasContact) {
      const contactDoc = {
        name: `${contact.firstName} ${contact.lastName}`.trim() || companyName,
        firstName: contact.firstName,
        lastName: contact.lastName,
        email: contact.email,
        phone: contact.phone,
        title: contact.title,
        isPrimary: true,
        createdAt: nowIso,
      };
      await Promise.all([
        leadRef.collection('contacts').doc('primary').set(contactDoc, { merge: true }),
        companyRef.collection('contacts').doc('primary').set(contactDoc, { merge: true }),
      ]);
    }

    const activityEntry = {
      type: 'Update',
      date: nowIso,
      author: actorName,
      notes: `Parent Shell Company "${companyName}" created directly in Signed status (no services required). Synced with NetSuite ID ${netSuiteId}${
        netsuiteSignUpSynced ? ' (CUSTOMER - Signed).' : ' (Sign Up status sync pending/warning).'
      }${notes ? ` Notes: ${notes}` : ''}`,
    };

    await Promise.all([
      leadRef.collection('activity').add(activityEntry),
      companyRef.collection('activity').add(activityEntry),
    ]);

    return NextResponse.json({
      success: true,
      companyId: netSuiteId,
      leadId: netSuiteId,
      netsuiteSignUpSynced,
      warnings,
      company: companyPayload,
    });
  } catch (error: any) {
    console.error('[API /api/companies/create-parent-shell] Unexpected error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error?.message || 'Unexpected error creating parent shell company.',
      },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  return createParentShellHandler(req);
}
