import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  DEFAULT_NON_CUSTOMER_ITEMS,
  NonCustomerItemDoc,
} from '@/lib/non-customer-items-types';
import { DEFAULT_CHART_OF_ACCOUNTS, GLAccountType } from '@/lib/accounting-types';

async function checkCatalogViewAuth(requestorUid?: string): Promise<boolean> {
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

  const allowedRoles = [
    'admin',
    'super_admin',
    'super admin',
    'superadmin',
    'super user',
    'finance',
    'debt management',
    'finance manager',
    'finanace manager',
  ];

  return allowedRoles.includes(role) || assignedRoles.some((r) => allowedRoles.includes(r));
}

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

async function seedDefaultNonCustomerItemsIfEmpty(
  db: FirebaseFirestore.Firestore
): Promise<NonCustomerItemDoc[]> {
  const batch = db.batch();
  const now = FieldValue.serverTimestamp();
  for (const item of DEFAULT_NON_CUSTOMER_ITEMS) {
    const ref = db.collection('non_customer_items').doc(item.id);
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
  return DEFAULT_NON_CUSTOMER_ITEMS;
}

// GET: Fetch all non-customer items
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const includeInactive = searchParams.get('includeInactive') === 'true';

    const db = getFirestore(adminApp);
    const snapshot = await db.collection('non_customer_items').get();

    if (snapshot.empty) {
      const seeded = await seedDefaultNonCustomerItemsIfEmpty(db);
      return NextResponse.json({
        success: true,
        items: includeInactive ? seeded : seeded.filter((i) => i.isActive),
        seededDefaults: true,
      });
    }

    const items: NonCustomerItemDoc[] = snapshot.docs
      .map((doc) => {
        const d = doc.data() || {};
        const glCode = String(d.glAccountCode || '').trim();
        const coa = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === glCode);
        return {
          id: doc.id,
          name: String(d.name || d.netsuiteItemName || doc.id).trim(),
          netsuiteItemName: String(d.netsuiteItemName || d.name || doc.id).trim(),
          netsuiteItemId: d.netsuiteItemId ? String(d.netsuiteItemId).trim() : undefined,
          netsuiteAccountCode: String(d.netsuiteAccountCode || '').trim(),
          netsuiteAccountName: String(d.netsuiteAccountName || '').trim(),
          glAccountCode: glCode,
          glAccountName: String(d.glAccountName || coa?.name || '').trim(),
          glAccountType: (d.glAccountType || coa?.type || 'Revenue') as GLAccountType,
          commissionModel: 'No Franchisee Commission' as const,
          commissionRate: 0 as const,
          excludeFromFinancialManagement: d.excludeFromFinancialManagement !== false,
          description: d.description ? String(d.description) : undefined,
          isActive: d.isActive !== false,
          createdAt: d.createdAt || null,
          updatedAt: d.updatedAt || null,
          createdBy: d.createdBy || undefined,
          updatedBy: d.updatedBy || undefined,
        };
      })
      .filter((item) => includeInactive || item.isActive)
      .sort((a, b) => a.name.localeCompare(b.name));

    return NextResponse.json({ success: true, items });
  } catch (err: any) {
    console.error('[NonCustomerItems GET] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to fetch non-customer items.' },
      { status: 500 }
    );
  }
}

// POST: Create or update a non-customer item
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      requestorUid,
      id,
      name,
      netsuiteItemName,
      netsuiteItemId,
      netsuiteAccountCode,
      netsuiteAccountName,
      glAccountCode,
      glAccountName,
      glAccountType,
      excludeFromFinancialManagement,
      description,
      isActive,
    } = body;

    if (!(await checkCatalogEditAuth(requestorUid))) {
      return NextResponse.json(
        { error: 'Unauthorized: Only Admins and Finance Managers can create non-customer items.' },
        { status: 403 }
      );
    }

    const cleanName = String(name || netsuiteItemName || '').trim();
    if (!cleanName) {
      return NextResponse.json({ error: 'Item Name is required.' }, { status: 400 });
    }

    const cleanGlCode = String(glAccountCode || '').trim();
    if (!cleanGlCode) {
      return NextResponse.json({ error: 'GL Account Code is required.' }, { status: 400 });
    }

    const coa = DEFAULT_CHART_OF_ACCOUNTS.find((a) => a.code === cleanGlCode);
    const db = getFirestore(adminApp);
    const docId = id
      ? String(id).trim().replace(/[^a-zA-Z0-9_-]/g, '_')
      : cleanName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');

    const docPayload: NonCustomerItemDoc = {
      id: docId,
      name: cleanName,
      netsuiteItemName: String(netsuiteItemName || cleanName).trim(),
      ...(netsuiteItemId ? { netsuiteItemId: String(netsuiteItemId).trim() } : {}),
      netsuiteAccountCode: String(netsuiteAccountCode || '').trim(),
      netsuiteAccountName: String(netsuiteAccountName || '').trim(),
      glAccountCode: cleanGlCode,
      glAccountName: String(glAccountName || coa?.name || '').trim(),
      glAccountType: (glAccountType || coa?.type || 'Revenue') as GLAccountType,
      commissionModel: 'No Franchisee Commission',
      commissionRate: 0,
      excludeFromFinancialManagement: excludeFromFinancialManagement !== false,
      ...(description ? { description: String(description).trim() } : {}),
      isActive: isActive !== false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      createdBy: requestorUid,
      updatedBy: requestorUid,
    };

    await db.collection('non_customer_items').doc(docId).set(docPayload, { merge: true });

    return NextResponse.json({ success: true, item: docPayload });
  } catch (err: any) {
    console.error('[NonCustomerItems POST] Error:', err);
    return NextResponse.json(
      { error: err.message || 'Failed to save non-customer item.' },
      { status: 500 }
    );
  }
}
