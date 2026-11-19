import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  DEFAULT_SURCHARGES_AND_FEES,
  SurchargeFeeItemDoc,
  SurchargeCalculationType,
} from '@/lib/surcharges-fees-types';
import type { CommissionModelType } from '@/lib/services-types';

async function checkCatalogEditAuth(requestorUid?: string): Promise<boolean> {
  if (!requestorUid) return false;
  if (EXCLUDED_ACCOUNTING_UIDS.includes(requestorUid)) return false;
  if (SUPER_ADMIN_UIDS.includes(requestorUid)) return true;

  const db = getFirestore(adminApp);
  const userDoc = await db.collection('users').doc(requestorUid).get();
  if (!userDoc.exists) return false;

  const uData = userDoc.data() || {};
  if (uData.isSuperAdmin === true) return true;

  const emailLower = String(uData.email || '').trim().toLowerCase();
  if (emailLower === 'aleyna.harnett@mailplus.com.au') return false;

  const role = String(uData.activeRole || uData.defaultRole || uData.role || '').trim().toLowerCase();
  const assignedRoles = Array.isArray(uData.assignedRoles)
    ? uData.assignedRoles.map((r: any) => String(r).trim().toLowerCase())
    : [];

  const allowedEditRoles = [
    'admin',
    'super_admin',
    'super admin',
    'superadmin',
    'super user',
    'finance manager',
    'finanace manager',
  ];

  return allowedEditRoles.includes(role) || assignedRoles.some((r) => allowedEditRoles.includes(r));
}

async function seedDefaultSurchargesAndFeesIfEmpty(
  db: FirebaseFirestore.Firestore
): Promise<SurchargeFeeItemDoc[]> {
  const batch = db.batch();
  const now = FieldValue.serverTimestamp();
  for (const item of DEFAULT_SURCHARGES_AND_FEES) {
    const ref = db.collection('surcharges_and_fees').doc(item.id);
    batch.set(
      ref,
      {
        ...item,
        createdAt: now,
        updatedAt: now,
      },
      { merge: true }
    );
  }
  await batch.commit();
  return DEFAULT_SURCHARGES_AND_FEES;
}

// GET: Fetch all surcharges & fees
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const includeInactive = searchParams.get('includeInactive') === 'true';

    const db = getFirestore(adminApp);
    const snapshot = await db.collection('surcharges_and_fees').get();

    if (snapshot.empty) {
      const seeded = await seedDefaultSurchargesAndFeesIfEmpty(db);
      return NextResponse.json({
        success: true,
        items: includeInactive ? seeded : seeded.filter((i) => i.isActive),
        seededDefaults: true,
      });
    }

    const items: SurchargeFeeItemDoc[] = snapshot.docs
      .map((doc) => {
        const d = doc.data() || {};
        const calcType: SurchargeCalculationType =
          d.calculationType === 'percentage' || d.calculationType === 'fixed'
            ? d.calculationType
            : 'auto';

        return {
          id: doc.id,
          name: String(d.name || d.netsuiteItemName || doc.id).trim(),
          code: String(d.code || d.name || doc.id).trim(),
          netsuiteItemName: String(d.netsuiteItemName || d.name || doc.id).trim(),
          netsuiteItemId: d.netsuiteItemId ? String(d.netsuiteItemId).trim() : undefined,
          calculationType: calcType,
          defaultRate: d.defaultRate != null && !isNaN(Number(d.defaultRate)) ? Number(d.defaultRate) : null,
          gstApplicable: d.gstApplicable ?? 'Yes',
          partnerCommissionModel: (d.partnerCommissionModel || 'No Franchisee Commission') as CommissionModelType,
          partnerCommissionRate: d.partnerCommissionRate ?? null,
          revenueAccountCode: String(d.revenueAccountCode || '4400').trim(),
          commissionAccountCode: d.commissionAccountCode ? String(d.commissionAccountCode).trim() : undefined,
          description: d.description || '',
          isAutoCalculated: true as const,
          isActive: d.isActive !== false,
          createdAt: d.createdAt?.toDate?.()?.toISOString?.() || d.createdAt || null,
          updatedAt: d.updatedAt?.toDate?.()?.toISOString?.() || d.updatedAt || null,
          createdBy: d.createdBy || undefined,
          updatedBy: d.updatedBy || undefined,
        };
      })
      .filter((item) => includeInactive || item.isActive);

    items.sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ success: true, items });
  } catch (error: any) {
    console.error('Error fetching surcharges & fees:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to fetch surcharges & fees.' },
      { status: 500 }
    );
  }
}

// POST: Create or upsert a surcharge / fee item
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { requestorUid, item } = body;

    if (!(await checkCatalogEditAuth(requestorUid))) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized: Only Admins and Finance Managers can manage surcharges & fees.' },
        { status: 403 }
      );
    }

    if (!item || (!item.name && !item.netsuiteItemName)) {
      return NextResponse.json(
        { success: false, error: 'Item Name or NetSuite Item Name is required.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const name = String(item.name || item.netsuiteItemName).trim();
    const netsuiteItemName = String(item.netsuiteItemName || item.name).trim();
    const rawId = String(item.id || '').trim();
    const docId = rawId
      ? rawId.replace(/[^a-zA-Z0-9_-]/g, '_')
      : name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') ||
        db.collection('surcharges_and_fees').doc().id;

    const calcType: SurchargeCalculationType =
      item.calculationType === 'percentage' || item.calculationType === 'fixed'
        ? item.calculationType
        : 'auto';

    const defaultRate =
      item.defaultRate !== undefined && item.defaultRate !== '' && item.defaultRate !== null && !isNaN(Number(item.defaultRate))
        ? Number(item.defaultRate)
        : null;

    const partnerCommRate =
      item.partnerCommissionRate !== undefined && item.partnerCommissionRate !== '' && item.partnerCommissionRate !== null
        ? (isNaN(Number(item.partnerCommissionRate)) ? item.partnerCommissionRate : Number(item.partnerCommissionRate))
        : null;

    const docPayload: Record<string, any> = {
      id: docId,
      name,
      code: String(item.code || name).trim(),
      netsuiteItemName,
      netsuiteItemId: item.netsuiteItemId ? String(item.netsuiteItemId).trim() : null,
      calculationType: calcType,
      defaultRate,
      gstApplicable: item.gstApplicable ?? 'Yes',
      partnerCommissionModel: item.partnerCommissionModel || 'No Franchisee Commission',
      partnerCommissionRate: partnerCommRate,
      revenueAccountCode: String(item.revenueAccountCode || '4400').trim(),
      commissionAccountCode: item.commissionAccountCode ? String(item.commissionAccountCode).trim() : null,
      description: String(item.description || '').trim(),
      isAutoCalculated: true,
      isActive: item.isActive !== false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: requestorUid || 'admin',
      updatedBy: requestorUid || 'admin',
    };

    await db.collection('surcharges_and_fees').doc(docId).set(docPayload, { merge: true });

    return NextResponse.json({
      success: true,
      message: `Surcharge / Fee '${name}' saved successfully.`,
      item: { ...docPayload, id: docId },
    });
  } catch (error: any) {
    console.error('Error saving surcharge / fee:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to save surcharge / fee.' },
      { status: 500 }
    );
  }
}
