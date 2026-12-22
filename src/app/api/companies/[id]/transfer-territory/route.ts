import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { requireAdminOrSuperAdmin } from '@/lib/api-auth';
import { getPreviousYmd } from '@/lib/customer-territory-transfer';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';
import { syncLocalMileCompanyFranchisee } from '@/services/localmile-franchisee-sync';
import {
  MAILPLUS_CORPORATE_FRANCHISEE_ID,
  MAILPLUS_CORPORATE_FRANCHISEE_NAME,
} from '@/lib/franchisee-resolver';
import type { CustomerTerritoryTransfer } from '@/lib/types';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const authResult = await requireAdminOrSuperAdmin(request);
    if (authResult.errorResponse) return authResult.errorResponse;

    const { id: companyId } = await context.params;
    if (!companyId) {
      return NextResponse.json(
        { success: false, message: 'Company ID is required.' },
        { status: 400 }
      );
    }

    const body = await request.json();
    const toFranchiseeIdRaw = String(body.toFranchiseeId || '').trim();
    const effectiveDate = String(body.effectiveDate || '').trim();
    const reason = (body.reason || 'Relocation') as CustomerTerritoryTransfer['reason'];
    const notes = String(body.notes || '').trim();

    if (!toFranchiseeIdRaw) {
      return NextResponse.json(
        { success: false, message: 'Target franchisee is required.' },
        { status: 400 }
      );
    }

    if (!/^\d{4}-\d{2}-\d{2}$/.test(effectiveDate)) {
      return NextResponse.json(
        { success: false, message: 'Valid effectiveDate (YYYY-MM-DD) is required.' },
        { status: 400 }
      );
    }

    const db = adminApp.firestore();

    // Locate company doc (companies first, fallback to leads)
    let docRef = db.collection('companies').doc(companyId);
    let docSnap = await docRef.get();
    let collectionName: 'companies' | 'leads' = 'companies';
    if (!docSnap.exists) {
      docRef = db.collection('leads').doc(companyId);
      docSnap = await docRef.get();
      collectionName = 'leads';
    }

    if (!docSnap.exists) {
      return NextResponse.json(
        { success: false, message: `Customer record ${companyId} not found.` },
        { status: 404 }
      );
    }

    const companyData = docSnap.data() || {};
    const fromFranchiseeId = String(
      companyData.franchisee_id ||
        companyData.franchiseeId ||
        companyData.franchiseeInternalId ||
        ''
    ).trim();
    const fromFranchiseeName = String(
      companyData.franchisee || companyData.franchiseeName || 'Unassigned'
    ).trim();

    // Resolve target franchisee document
    let franSnap = await db.collection('franchisees').doc(toFranchiseeIdRaw).get();
    if (!franSnap.exists) {
      const q = await db
        .collection('franchisees')
        .where('internalId', '==', toFranchiseeIdRaw)
        .limit(1)
        .get();
      if (!q.empty) {
        franSnap = q.docs[0];
      } else {
        const qNum = !isNaN(Number(toFranchiseeIdRaw))
          ? await db
              .collection('franchisees')
              .where('internalId', '==', Number(toFranchiseeIdRaw))
              .limit(1)
              .get()
          : null;
        if (qNum && !qNum.empty) {
          franSnap = qNum.docs[0];
        }
      }
    }

    let toFranchiseeId: string;
    let toFranchiseeName: string;

    if (!franSnap.exists) {
      if (toFranchiseeIdRaw === MAILPLUS_CORPORATE_FRANCHISEE_ID) {
        toFranchiseeId = MAILPLUS_CORPORATE_FRANCHISEE_ID;
        toFranchiseeName = MAILPLUS_CORPORATE_FRANCHISEE_NAME;
      } else {
        return NextResponse.json(
          { success: false, message: `Target franchisee ${toFranchiseeIdRaw} not found.` },
          { status: 404 }
        );
      }
    } else {
      const toFranData = franSnap.data() || {};
      toFranchiseeId = String(toFranData.internalId || franSnap.id).trim();
      toFranchiseeName = String(toFranData.name || body.toFranchiseeName || toFranchiseeId).trim();
    }

    if (
      fromFranchiseeId &&
      toFranchiseeId &&
      fromFranchiseeId.toLowerCase() === toFranchiseeId.toLowerCase()
    ) {
      return NextResponse.json(
        { success: false, message: 'Customer is already assigned to this franchisee.' },
        { status: 400 }
      );
    }

    const nowIso = new Date().toISOString();
    const oldFranchiseeLastDay = getPreviousYmd(effectiveDate);
    const transferRecord: CustomerTerritoryTransfer = {
      id: `tr_${Date.now()}`,
      fromFranchiseeId: fromFranchiseeId || 'unassigned',
      fromFranchiseeName,
      toFranchiseeId,
      toFranchiseeName,
      effectiveDate,
      oldFranchiseeLastDay,
      reason,
      ...(notes ? { notes } : {}),
      transferredByUid: authResult.user.uid,
      transferredByEmail: authResult.user.email || undefined,
      createdAt: nowIso,
    };

    const existingHistory: CustomerTerritoryTransfer[] = Array.isArray(
      companyData.territoryHistory
    )
      ? [...companyData.territoryHistory]
      : [];

    const updatedHistory = [...existingHistory, transferRecord];

    await docRef.update({
      franchisee: toFranchiseeName,
      franchisee_id: toFranchiseeId,
      franchiseeInternalId: toFranchiseeId,
      currentTerritoryStartDate: effectiveDate,
      territoryHistory: updatedHistory,
      updatedAt: nowIso,
    });

    // Log activity on the customer record
    const activityNote = `Territory transferred from "${fromFranchiseeName}" (${fromFranchiseeId || 'N/A'}) to "${toFranchiseeName}" (${toFranchiseeId}) effective ${effectiveDate}. Outgoing billing ends ${oldFranchiseeLastDay}. Reason: ${reason}${notes ? ` — ${notes}` : ''}`;

    await docRef
      .collection('activity')
      .add({
        type: 'Territory Transfer',
        notes: activityNote,
        author: authResult.user.email || 'Admin',
        date: nowIso,
        createdAt: nowIso,
      })
      .catch((err) => {
        console.warn('[transfer-territory] Activity log write failed:', err);
      });

    await db
      .collection('audit_logs')
      .add({
        action: 'TRANSFER_CUSTOMER_TERRITORY',
        collectionName,
        companyId,
        companyName: companyData.companyName || companyData.name || '',
        performedByUid: authResult.user.uid,
        performedByEmail: authResult.user.email || null,
        transferRecord,
        createdAt: nowIso,
      })
      .catch(() => null);

    // Sync updated franchiseeId to NetSuite existing customer record (Scriptlet 1900)
    let netSuiteSynced = false;
    let netSuiteMessage = '';
    try {
      const nsTargetId = String(
        companyData.internalid || companyData.internalId || companyId
      ).trim();
      const nsRes = await sendCompanyCustomerUpdateToNetSuite({
        internalId: nsTargetId,
        companyName: companyData.companyName || companyData.name || '',
        email: companyData.customerServiceEmail || '',
        serviceEmail: companyData.customerServiceEmail || '',
        accountsEmail: companyData.customerEmail || '',
        phone: companyData.customerPhone || '',
        website: companyData.websiteUrl || '',
        industry: companyData.industryCategory || '',
        franchiseeId: toFranchiseeId,
        prospectPlusId: companyId,
        abn: companyData.abn || '',
        userEmail: authResult.user.email || undefined,
      });
      netSuiteSynced = nsRes.success;
      netSuiteMessage = nsRes.message;
    } catch (nsErr: any) {
      netSuiteMessage = nsErr?.message || 'NetSuite sync failed';
      console.warn('[transfer-territory] NetSuite update warning:', nsErr);
    }

    // Sync updated franchisee to LocalMile-Plus (if company exists there)
    let localMileSynced = false;
    let localMileMessage = '';
    try {
      const lmRes = await syncLocalMileCompanyFranchisee({
        companyId,
        franchiseeId: toFranchiseeId,
        franchiseeName: toFranchiseeName,
        performedByEmail: authResult.user.email || undefined,
      });
      localMileSynced = lmRes.synced;
      localMileMessage = lmRes.message;
    } catch (lmErr: any) {
      localMileMessage = lmErr?.message || 'LocalMile sync failed';
      console.warn('[transfer-territory] LocalMile sync warning:', lmErr);
    }

    return NextResponse.json({
      success: true,
      message: `Transferred ${companyData.companyName || 'customer'} to ${toFranchiseeName} effective ${effectiveDate}.`,
      transferRecord,
      territoryHistory: updatedHistory,
      currentTerritoryStartDate: effectiveDate,
      toFranchiseeId,
      toFranchiseeName,
      netSuiteSynced,
      netSuiteMessage,
      localMileSynced,
      localMileMessage,
    });
  } catch (error: any) {
    console.error('[POST /api/companies/[id]/transfer-territory] Error:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to transfer customer territory.' },
      { status: 500 }
    );
  }
}
