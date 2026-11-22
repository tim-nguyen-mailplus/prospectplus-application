import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import { ProductDoc } from '@/lib/products-types';
import fs from 'fs';
import path from 'path';
import Papa from 'papaparse';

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
    'super user',
    'superadmin',
    'finance',
    'debt management',
    'finance manager',
    'finanace manager'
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

  // Strictly exclude 'finance' - only Admins, SuperAdmins, and Finance Managers can edit/create
  const allowedEditRoles = [
    'admin',
    'super_admin',
    'super admin',
    'super user',
    'superadmin',
    'finance manager',
    'finanace manager'
  ];

  return allowedEditRoles.includes(role) || assignedRoles.some((r) => allowedEditRoles.includes(r));
}

function parseNumber(val: any, fallback = 0): number {
  if (val === undefined || val === null || val === '') return fallback;
  const num = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(num) ? fallback : num;
}

// Seed from docs/MPProductNonInventoryItemNewPricingPricePlansResults771.csv if collection is empty
async function seedDefaultProductsFromCsvIfEmpty(db: FirebaseFirestore.Firestore): Promise<ProductDoc[]> {
  try {
    const csvPath = path.join(process.cwd(), 'docs', 'MPProductNonInventoryItemNewPricingPricePlansResults771.csv');
    if (!fs.existsSync(csvPath)) return [];

    const fileContent = fs.readFileSync(csvPath, 'utf-8');
    const parsed = Papa.parse(fileContent, { header: true, skipEmptyLines: true });
    if (!parsed.data || parsed.data.length === 0) return [];

    const batch = db.batch();
    const seeded: ProductDoc[] = [];

    for (const row of parsed.data as any[]) {
      const rawId = String(row['Internal ID'] || row['id'] || '').trim();
      if (!rawId) continue;

      const name = String(row['Name'] || row['Display Name'] || rawId).trim();
      const displayName = String(row['Display Name'] || name).trim();
      const deliverySpeed = String(row['Delivery Speeds'] || row['deliverySpeed'] || 'Express').trim();
      const pricePlan = String(row['Price Plans'] || row['pricePlan'] || '').trim();
      const carrier = String(row['Carrier'] || row['carrier'] || '').trim();
      const productWeight = String(row['Product Weight'] || row['productWeight'] || '').trim();
      const productType = String(row['Product Type'] || row['productType'] || 'Satchel').trim();

      const salesPriceIncGst = parseNumber(row['Sales Price (inc GST)'] ?? row['Sales Price inc GST']);
      const salesPriceExcGst = parseNumber(row['Sales Price (exc GST)'] ?? row['Sales Price exc GST']);
      const purchasePriceExcGst = parseNumber(row['Purchase Price (exc GST)'] ?? row['Purchase Price exc GST']);
      const partnerCommissionRate = parseNumber(row['Partner Commission Rate']);

      const docData: any = {
        id: rawId,
        internalId: rawId,
        name,
        displayName,
        deliverySpeed,
        pricePlan,
        carrier,
        productWeight,
        productType,
        salesPriceIncGst,
        salesPriceExcGst,
        purchasePriceExcGst,
        partnerCommissionRate,
        isActive: true,
        updatedAt: FieldValue.serverTimestamp(),
        lastUpdatedAt: FieldValue.serverTimestamp(),
      };

      const docRef = db.collection('products').doc(rawId);
      batch.set(docRef, docData, { merge: true });
      seeded.push({
        ...docData,
        franchiseeCommissions: {},
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      });
    }

    if (seeded.length > 0) {
      await batch.commit();
    }
    return seeded;
  } catch (err) {
    console.warn('Could not auto-seed default products CSV:', err);
    return [];
  }
}

// GET: Fetch all products (with option to include inactive)
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const includeInactive = searchParams.get('includeInactive') === 'true';

    const db = getFirestore(adminApp);
    let query: FirebaseFirestore.Query = db.collection('products');

    if (!includeInactive) {
      query = query.where('isActive', '==', true);
    }

    let snapshot = await query.get();

    const hasPremiumMerchant = snapshot.docs.some(
      doc => doc.data()?.pricePlan === 'Premium Merchant' && doc.data()?.isActive !== false
    );

    // Auto-seed from the bundled CSV if the products collection is empty or missing the default Premium Merchant plan
    if (snapshot.empty || !hasPremiumMerchant) {
      const seeded = await seedDefaultProductsFromCsvIfEmpty(db);
      if (seeded.length > 0 && snapshot.empty) {
        seeded.sort((a, b) => a.name.localeCompare(b.name));
        return NextResponse.json({ success: true, products: seeded, seeded: true });
      }
      if (seeded.length > 0) {
        snapshot = await query.get();
      }
    }

    const products: ProductDoc[] = snapshot.docs.map(doc => {
      const data = doc.data();
      const salesPriceExcGst = parseNumber(data.salesPriceExcGst);
      const salesPriceIncGst = data.salesPriceIncGst != null
        ? parseNumber(data.salesPriceIncGst)
        : Number((salesPriceExcGst * 1.1).toFixed(2));
      const purchasePriceExcGst = parseNumber(data.purchasePriceExcGst);
      const partnerCommissionRate = parseNumber(data.partnerCommissionRate);

      return {
        id: doc.id,
        internalId: String(data.internalId || data.id || doc.id),
        name: data.name || data.displayName || doc.id,
        displayName: data.displayName || data.name || doc.id,
        deliverySpeed: data.deliverySpeed || 'Express',
        pricePlan: data.pricePlan || '',
        carrier: data.carrier || '',
        productWeight: data.productWeight || '',
        productType: data.productType || 'Satchel',
        salesPriceIncGst,
        salesPriceExcGst,
        purchasePriceExcGst,
        partnerCommissionRate,
        isActive: data.isActive !== false,
        createdAt: data.createdAt?.toDate?.()?.toISOString?.() || data.createdAt || null,
        updatedAt: data.updatedAt?.toDate?.()?.toISOString?.() || data.lastUpdatedAt?.toDate?.()?.toISOString?.() || data.updatedAt || null,
        franchiseeCommissions: data.franchiseeCommissions || {},
      };
    });

    products.sort((a, b) => {
      const planCmp = (a.pricePlan || '').localeCompare(b.pricePlan || '');
      if (planCmp !== 0) return planCmp;
      return (a.name || '').localeCompare(b.name || '');
    });

    return NextResponse.json({ success: true, products });
  } catch (error: any) {
    console.error('Error fetching products:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

// POST: Create a new Product item
export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { requestorUid, product } = body;

    const isAuthorized = await checkCatalogEditAuth(requestorUid);
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admins and Finance Managers can create products.' },
        { status: 403 }
      );
    }

    if (!product || (!product.id && !product.internalId && !product.name)) {
      return NextResponse.json(
        { success: false, message: 'Internal ID and Product Name are required.' },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const rawId = String(product.id || product.internalId || '').trim();
    const docId = rawId ? rawId.replace(/[^a-zA-Z0-9_-]/g, '_') : db.collection('products').doc().id;

    const salesPriceIncGst = parseNumber(product.salesPriceIncGst);
    const salesPriceExcGst = parseNumber(product.salesPriceExcGst);
    const purchasePriceExcGst = parseNumber(product.purchasePriceExcGst);
    const partnerCommissionRate = parseNumber(product.partnerCommissionRate);

    const productDoc: Record<string, any> = {
      id: docId,
      internalId: rawId || docId,
      name: String(product.name || product.displayName || docId).trim(),
      displayName: String(product.displayName || product.name || docId).trim(),
      deliverySpeed: String(product.deliverySpeed || 'Express').trim(),
      pricePlan: String(product.pricePlan || 'Express Business').trim(),
      carrier: String(product.carrier || 'MP').trim(),
      productWeight: String(product.productWeight || '').trim(),
      productType: String(product.productType || 'Satchel').trim(),
      salesPriceIncGst,
      salesPriceExcGst,
      purchasePriceExcGst,
      partnerCommissionRate,
      isActive: product.isActive !== false,
      franchiseeCommissions: product.franchiseeCommissions || {},
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
      lastUpdatedAt: FieldValue.serverTimestamp(),
      updatedBy: requestorUid || 'admin',
    };

    await db.collection('products').doc(docId).set(productDoc, { merge: true });

    return NextResponse.json({
      success: true,
      message: `Product '${productDoc.name}' created successfully.`,
      product: { ...productDoc, id: docId }
    });
  } catch (error: any) {
    console.error('Error creating product:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to create product' },
      { status: 500 }
    );
  }
}

