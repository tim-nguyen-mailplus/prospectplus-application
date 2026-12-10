import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { sendNewLeadToNetSuite } from '@/services/netsuite';
import {
  SpecialCustomerType,
  SpecialBillingRole,
  formatSpecialCustomerName,
  cleanSpecialCustomerName,
  getSpecialCustomerPrefix,
} from '@/lib/special-customer-utils';
import { getSydneyISOString } from '@/lib/utils';

import { requireAdminOrSuperAdmin } from '@/lib/api-auth';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

export async function POST(req: NextRequest) {
  try {
    const authResult = await requireAdminOrSuperAdmin(req);
    if (authResult.errorResponse) {
      return authResult.errorResponse;
    }

    const body = await req.json();
    const {
      creationMode = 'twin', // 'twin' | 'counterpart' | 'link_existing'
      specialCustomerType = 'Secure Cash',
      companyName,
      customerPhone,
      customerServiceEmail,
      websiteUrl,
      abn,
      industryCategory,
      address,
      contact,
      franchisee,
      franchiseeInternalId,
      franchiseeName,
      salesRepAssigned,
      accountManagerAssigned,
      dialerAssigned,
      discoveryData,
      notes,
      requestorName,
      requestorEmail,
      // For counterpart mode or link_existing mode:
      existingId,
      existingCollection = 'leads',
      targetId,
      targetCollection = 'leads',
    } = body || {};

    const nowIso = getSydneyISOString();
    const cleanName = cleanSpecialCustomerName(companyName);

    if (!cleanName && creationMode !== 'link_existing') {
      return NextResponse.json(
        { success: false, error: 'A valid company name is required.' },
        { status: 400 }
      );
    }

    // =========================================================================
    // MODE 1: LINK TWO EXISTING ACCOUNTS
    // =========================================================================
    if (creationMode === 'link_existing') {
      if (!existingId || !targetId) {
        return NextResponse.json(
          { success: false, error: 'Both existingId and targetId are required for link_existing mode.' },
          { status: 400 }
        );
      }

      const doc1Ref = db.collection(existingCollection).doc(existingId);
      const doc2Ref = db.collection(targetCollection).doc(targetId);

      const [snap1, snap2] = await Promise.all([doc1Ref.get(), doc2Ref.get()]);
      if (!snap1.exists || !snap2.exists) {
        return NextResponse.json(
          { success: false, error: 'One or both accounts could not be found.' },
          { status: 404 }
        );
      }

      const data1 = snap1.data() || {};
      const data2 = snap2.data() || {};

      const name1 = data1.companyName || data1.name || '';
      const name2 = data2.companyName || data2.name || '';

      const prefix = getSpecialCustomerPrefix(specialCustomerType).toLowerCase();
      const is1Parent = name1.toLowerCase().startsWith(prefix);
      const is2Parent = name2.toLowerCase().startsWith(prefix);

      const role1: SpecialBillingRole = is1Parent ? 'Parent Company' : 'End Customer';
      const role2: SpecialBillingRole = is2Parent ? 'Parent Company' : 'End Customer';

      const groupId =
        data1.specialCustomerGroupId ||
        data2.specialCustomerGroupId ||
        `sc_grp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      await Promise.all([
        doc1Ref.set(
          {
            specialCustomerType,
            specialBillingRole: role1,
            linkedSpecialAccountId: targetId,
            linkedSpecialAccountCollection: targetCollection,
            linkedSpecialAccountName: name2,
            specialCustomerGroupId: groupId,
            updatedAt: nowIso,
          },
          { merge: true }
        ),
        doc2Ref.set(
          {
            specialCustomerType,
            specialBillingRole: role2,
            linkedSpecialAccountId: existingId,
            linkedSpecialAccountCollection: existingCollection,
            linkedSpecialAccountName: name1,
            specialCustomerGroupId: groupId,
            updatedAt: nowIso,
          },
          { merge: true }
        ),
      ]);

      const logText = `Linked to special customer counterpart: ${name2} (${targetId}) by ${requestorName || 'System'}.`;
      await Promise.all([
        doc1Ref.collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: logText,
          author: requestorName || 'System',
        }),
        doc2Ref.collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: `Linked to special customer counterpart: ${name1} (${existingId}) by ${requestorName || 'System'}.`,
          author: requestorName || 'System',
        }),
      ]);

      return NextResponse.json({
        success: true,
        message: 'Accounts successfully linked.',
        specialCustomerGroupId: groupId,
      });
    }

    // =========================================================================
    // MODE 2: CREATE A COUNTERPART FOR AN EXISTING ACCOUNT
    // =========================================================================
    if (creationMode === 'counterpart') {
      if (!existingId) {
        return NextResponse.json(
          { success: false, error: 'existingId is required for counterpart creation mode.' },
          { status: 400 }
        );
      }

      const existingRef = db.collection(existingCollection).doc(existingId);
      const existingSnap = await existingRef.get();
      if (!existingSnap.exists) {
        return NextResponse.json(
          { success: false, error: `Existing record with ID ${existingId} not found.` },
          { status: 404 }
        );
      }

      const existingData = existingSnap.data() || {};
      const currentName = existingData.companyName || existingData.name || cleanName;
      const prefix = getSpecialCustomerPrefix(specialCustomerType).toLowerCase();
      const isCurrentParent = currentName.toLowerCase().startsWith(prefix);

      // New counterpart will have the opposite role
      const counterpartRole: SpecialBillingRole = isCurrentParent ? 'End Customer' : 'Parent Company';
      const counterpartName = formatSpecialCustomerName(cleanName, specialCustomerType, counterpartRole);

      const partnerBucket =
        specialCustomerType === 'Secure Cash'
          ? 'secure_cash'
          : specialCustomerType === 'NeoPost'
            ? 'neopost'
            : specialCustomerType === 'Iron Mountain'
              ? 'iron_mountain'
              : specialCustomerType === 'Dashback'
                ? 'dashback'
                : (existingData.bucket || 'outbound');
      // Both Parent Company and End Customer belong in the Partner Program bucket and need not be assigned to AMs
      const targetBucket = partnerBucket;

      // Call NetSuite for the new counterpart
      const nsPayload = {
        companyName: counterpartName,
        customerPhone: customerPhone || existingData.customerPhone || '',
        customerServiceEmail: customerServiceEmail || existingData.customerServiceEmail || '',
        websiteUrl: websiteUrl || existingData.websiteUrl || '',
        abn: abn || existingData.abn || '',
        industryCategory: industryCategory || existingData.industryCategory || '',
        campaign: specialCustomerType,
        leadSource: specialCustomerType,
        bucket: targetBucket,
        address: address || existingData.address || {},
        contact: contact || (existingData.contacts && existingData.contacts[0]) || {},
        franchiseeInternalId: franchiseeInternalId || existingData.franchiseeInternalId || existingData.franchisee_id,
        franchiseeName: franchiseeName || existingData.franchiseeName || existingData.franchisee,
        initialNotes: `Special Customer (${specialCustomerType}) - ${counterpartRole}. Created as counterpart to ${currentName} (${existingId}).`,
      };

      const nsResult = await sendNewLeadToNetSuite(nsPayload as any);
      if (!nsResult.success || !nsResult.leadId) {
        return NextResponse.json(
          { success: false, error: nsResult.message || 'Failed to create counterpart in NetSuite.' },
          { status: 500 }
        );
      }

      const newLeadId = String(nsResult.leadId);
      const groupId =
        existingData.specialCustomerGroupId ||
        `sc_grp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

      // Save new counterpart lead in Firestore
      const newLeadData: any = {
        id: newLeadId,
        internalid: newLeadId,
        ...(nsResult.salesRecordInternalId ? { salesRecordInternalId: nsResult.salesRecordInternalId } : {}),
        companyName: counterpartName,
        status: 'New',
        customerStatus: 'New',
        specialCustomerType,
        specialBillingRole: counterpartRole,
        linkedSpecialAccountId: existingId,
        linkedSpecialAccountCollection: existingCollection,
        linkedSpecialAccountName: currentName,
        specialCustomerGroupId: groupId,
        bucket: targetBucket,
        customerPhone: nsPayload.customerPhone,
        customerServiceEmail: nsPayload.customerServiceEmail,
        websiteUrl: nsPayload.websiteUrl,
        abn: nsPayload.abn,
        address: nsPayload.address,
        franchisee: nsPayload.franchiseeName,
        franchiseeName: nsPayload.franchiseeName,
        franchisee_id: nsPayload.franchiseeInternalId,
        franchiseeInternalId: nsPayload.franchiseeInternalId,
        salesRepAssigned: '',
        accountManagerAssigned: '',
        dialerAssigned: dialerAssigned || existingData.dialerAssigned || '',
        syncedWithNetSuite: true,
        createdAt: nowIso,
        updatedAt: nowIso,
      };

      await db.collection('leads').doc(newLeadId).set(newLeadData);

      // Update existing record with bi-directional link and role
      const existingRole: SpecialBillingRole = isCurrentParent ? 'Parent Company' : 'End Customer';
      await existingRef.set(
        {
          specialCustomerType,
          specialBillingRole: existingRole,
          linkedSpecialAccountId: newLeadId,
          linkedSpecialAccountCollection: 'leads',
          linkedSpecialAccountName: counterpartName,
          specialCustomerGroupId: groupId,
          updatedAt: nowIso,
        },
        { merge: true }
      );

      // Log activity on both
      await Promise.all([
        db.collection('leads').doc(newLeadId).collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: `Created via ProspectPlus Special Customer Program (${specialCustomerType} / ${counterpartRole}). Linked to existing counterpart: ${currentName} (${existingId}).`,
          author: requestorName || 'System',
        }),
        existingRef.collection('activity').add({
          type: 'Update',
          date: nowIso,
          notes: `Created & linked new NetSuite counterpart: ${counterpartName} (ID: ${newLeadId}) by ${requestorName || 'System'}.`,
          author: requestorName || 'System',
        }),
      ]);

      return NextResponse.json({
        success: true,
        newLeadId,
        linkedId: existingId,
        counterpartName,
        specialCustomerGroupId: groupId,
      });
    }

    // =========================================================================
    // MODE 3: TWIN CREATION (CREATE BOTH ACCOUNTS SIMULTANEOUSLY)
    // =========================================================================
    const parentName = formatSpecialCustomerName(cleanName, specialCustomerType, 'Parent Company');
    const customerName = formatSpecialCustomerName(cleanName, specialCustomerType, 'End Customer');

    const parentBucket =
      specialCustomerType === 'Secure Cash'
        ? 'secure_cash'
        : specialCustomerType === 'NeoPost'
          ? 'neopost'
          : specialCustomerType === 'Iron Mountain'
            ? 'iron_mountain'
            : specialCustomerType === 'Dashback'
              ? 'dashback'
              : 'outbound';
    // Both Parent Company and End Customer belong in the Partner Program bucket and are not assigned to AMs
    const customerBucket = parentBucket;

    // 1. Call NetSuite for Parent-Billed Account (e.g. SC - Acme)
    const nsPayloadParent = {
      companyName: parentName,
      customerPhone: customerPhone || '',
      customerServiceEmail: customerServiceEmail || '',
      websiteUrl: websiteUrl || '',
      abn: abn || '',
      industryCategory: industryCategory || '',
      campaign: specialCustomerType,
      leadSource: specialCustomerType,
      bucket: parentBucket,
      address: address || {},
      contact: contact || {},
      franchiseeInternalId: franchiseeInternalId || undefined,
      franchiseeName: franchiseeName || undefined,
      salesRepAssigned: undefined,
      accountManagerAssigned: undefined,
      dialerAssigned: dialerAssigned || undefined,
      initialNotes: `Special Customer (${specialCustomerType}) - Parent Billed Account. ${notes || ''}`.trim(),
    };

    const nsResultParent = await sendNewLeadToNetSuite(nsPayloadParent as any);
    if (!nsResultParent.success || !nsResultParent.leadId) {
      return NextResponse.json(
        {
          success: false,
          error: `Failed to create Parent-Billed lead (${parentName}) in NetSuite: ${nsResultParent.message}`,
        },
        { status: 500 }
      );
    }
    const parentLeadId = String(nsResultParent.leadId);

    // 2. Call NetSuite for End-Customer-Billed Account (e.g. Acme)
    const nsPayloadCustomer = {
      companyName: customerName,
      customerPhone: customerPhone || '',
      customerServiceEmail: customerServiceEmail || '',
      websiteUrl: websiteUrl || '',
      abn: abn || '',
      industryCategory: industryCategory || '',
      campaign: 'Outbound',
      leadSource: specialCustomerType,
      bucket: customerBucket,
      address: address || {},
      contact: contact || {},
      franchiseeInternalId: franchiseeInternalId || undefined,
      franchiseeName: franchiseeName || undefined,
      salesRepAssigned: undefined,
      accountManagerAssigned: undefined,
      dialerAssigned: dialerAssigned || undefined,
      initialNotes: `Special Customer (${specialCustomerType}) - Direct End-Customer Billed Account. ${notes || ''}`.trim(),
    };

    const nsResultCustomer = await sendNewLeadToNetSuite(nsPayloadCustomer as any);
    if (!nsResultCustomer.success || !nsResultCustomer.leadId) {
      return NextResponse.json(
        {
          success: false,
          error: `Parent account (${parentName}) was created with ID ${parentLeadId}, but creating Direct Customer account (${customerName}) failed: ${nsResultCustomer.message}`,
          partialSuccess: true,
          parentLeadId,
        },
        { status: 500 }
      );
    }
    const customerLeadId = String(nsResultCustomer.leadId);

    // 3. Save both to Firestore with mutual cross-linking
    const groupId = `sc_grp_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;

    const baseFirestoreDoc = {
      customerPhone: customerPhone || '',
      customerServiceEmail: customerServiceEmail || '',
      websiteUrl: websiteUrl || '',
      abn: abn || '',
      industryCategory: industryCategory || '',
      address: address || {},
      contact: contact || {},
      contacts: contact ? [contact] : [],
      franchisee: franchiseeName || franchisee || '',
      franchiseeName: franchiseeName || franchisee || '',
      franchisee_id: franchiseeInternalId || '',
      franchiseeInternalId: franchiseeInternalId || '',
      salesRepAssigned: '',
      accountManagerAssigned: '',
      dialerAssigned: dialerAssigned || '',
      discoveryData: discoveryData || null,
      syncedWithNetSuite: true,
      status: 'New',
      customerStatus: 'New',
      specialCustomerType,
      specialCustomerGroupId: groupId,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const parentDocData = {
      ...baseFirestoreDoc,
      id: parentLeadId,
      internalid: parentLeadId,
      ...(nsResultParent.salesRecordInternalId ? { salesRecordInternalId: nsResultParent.salesRecordInternalId } : {}),
      companyName: parentName,
      bucket: parentBucket,
      specialBillingRole: 'Parent Company' as SpecialBillingRole,
      ...(parentName.trim().toUpperCase().startsWith('SC -') ? { accountAdminFeeNotApplicable: 'Yes' } : {}),
      linkedSpecialAccountId: customerLeadId,
      linkedSpecialAccountCollection: 'leads' as const,
      linkedSpecialAccountName: customerName,
    };

    const customerDocData = {
      ...baseFirestoreDoc,
      id: customerLeadId,
      internalid: customerLeadId,
      ...(nsResultCustomer.salesRecordInternalId ? { salesRecordInternalId: nsResultCustomer.salesRecordInternalId } : {}),
      companyName: customerName,
      bucket: customerBucket,
      specialBillingRole: 'End Customer' as SpecialBillingRole,
      linkedSpecialAccountId: parentLeadId,
      linkedSpecialAccountCollection: 'leads' as const,
      linkedSpecialAccountName: parentName,
    };

    const batch = db.batch();
    batch.set(db.collection('leads').doc(parentLeadId), parentDocData, { merge: true });
    batch.set(db.collection('leads').doc(customerLeadId), customerDocData, { merge: true });
    await batch.commit();

    // 4. Log audit timeline activities
    await Promise.all([
      db.collection('leads').doc(parentLeadId).collection('activity').add({
        type: 'Update',
        date: nowIso,
        notes: `Created via ProspectPlus Special Customer Program (${specialCustomerType} / Parent Billed). Linked to Direct Customer Lead: ${customerName} (ID: ${customerLeadId}).`,
        author: requestorName || 'System',
      }),
      db.collection('leads').doc(customerLeadId).collection('activity').add({
        type: 'Update',
        date: nowIso,
        notes: `Created via ProspectPlus Special Customer Program (${specialCustomerType} / End Customer Billed). Linked to Parent Billed Lead: ${parentName} (ID: ${parentLeadId}).`,
        author: requestorName || 'System',
      }),
    ]);

    return NextResponse.json({
      success: true,
      parentLeadId,
      customerLeadId,
      parentCompanyName: parentName,
      customerCompanyName: customerName,
      specialCustomerGroupId: groupId,
      primaryLeadId: parentLeadId,
    });
  } catch (err: any) {
    console.error('Error in create-special-customer-pair route:', err);
    return NextResponse.json(
      { success: false, error: err.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
