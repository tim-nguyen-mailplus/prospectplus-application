import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import fs from 'fs';
import path from 'path';
import Papa from 'papaparse';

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
    'super user',
    'superadmin',
    'finance manager',
    'finanace manager'
  ];

  return allowedEditRoles.includes(role) || assignedRoles.some((r) => allowedEditRoles.includes(r));
}

function parseNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  const parsed = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(parsed) ? 0 : parsed;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { products: inputProducts, useBundledCsv, requestorUid } = body;

    const isAuthorized = await checkCatalogEditAuth(requestorUid);
    if (!isAuthorized) {
      return NextResponse.json(
        { success: false, message: 'Unauthorized: Only Admins and Finance Managers can import products.' },
        { status: 403 }
      );
    }

    let productsToImport: any[] = [];

    if (useBundledCsv) {
      const csvPath = path.join(process.cwd(), 'docs', 'MPProductNonInventoryItemNewPricingPricePlansResults771.csv');
      if (!fs.existsSync(csvPath)) {
        return NextResponse.json(
          { success: false, message: 'Bundled CSV file not found in docs/ directory.' },
          { status: 404 }
        );
      }
      const csvText = fs.readFileSync(csvPath, 'utf-8');
      const parsed = Papa.parse(csvText, { header: true, skipEmptyLines: true });
      productsToImport = (parsed.data as any[]).map((row: any) => ({
        id: row['Internal ID'] || row['id'],
        name: row['Name'] || row['Display Name'] || row['name'],
        displayName: row['Display Name'] || row['Name'] || row['displayName'],
        deliverySpeed: row['Delivery Speeds'] || row['Delivery Speed'] || row['deliverySpeed'],
        pricePlan: row['Price Plans'] || row['Price Plan'] || row['pricePlan'],
        carrier: row['Carrier'] || row['carrier'],
        productWeight: row['Product Weight'] || row['productWeight'],
        productType: row['Product Type'] || row['productType'],
        salesPriceIncGst: row['Sales Price (inc GST)'] ?? row['Sales Price inc GST'] ?? row['salesPriceIncGst'],
        salesPriceExcGst: row['Sales Price (exc GST)'] ?? row['Sales Price exc GST'] ?? row['salesPriceExcGst'],
        purchasePriceExcGst: row['Purchase Price (exc GST)'] ?? row['Purchase Price exc GST'] ?? row['purchasePriceExcGst'],
        partnerCommissionRate: row['Partner Commission Rate'] ?? row['partnerCommissionRate'],
      }));
    } else if (Array.isArray(inputProducts)) {
      productsToImport = inputProducts;
    } else {
      return NextResponse.json(
        { success: false, message: "The request payload must contain a 'products' array or 'useBundledCsv: true'." },
        { status: 400 }
      );
    }

    const db = getFirestore(adminApp);
    const batchSize = 400;
    const batches: FirebaseFirestore.WriteBatch[] = [];
    let currentBatch = db.batch();
    let currentBatchCount = 0;
    const errors: any[] = [];
    const importedIds = new Set<string>();

    for (let i = 0; i < productsToImport.length; i++) {
      const p = productsToImport[i];
      const rawId = String(p.id || p.internalId || '').trim();
      if (!rawId) {
        errors.push({ row: i + 1, product: p, error: 'Missing Internal ID' });
        continue;
      }

      importedIds.add(rawId);
      const docRef = db.collection('products').doc(rawId);

      const name = String(p.name || p.displayName || rawId).trim();
      const displayName = String(p.displayName || name).trim();
      const deliverySpeed = String(p.deliverySpeed || 'Express').trim();
      const pricePlan = String(p.pricePlan || '').trim();
      const carrier = String(p.carrier || '').trim();
      const productWeight = String(p.productWeight || '').trim();
      const productType = String(p.productType || 'Satchel').trim();

      const salesPriceIncGst = parseNumber(p.salesPriceIncGst);
      const salesPriceExcGst = parseNumber(p.salesPriceExcGst);
      const purchasePriceExcGst = parseNumber(p.purchasePriceExcGst);
      const partnerCommissionRate = parseNumber(p.partnerCommissionRate);

      currentBatch.set(docRef, {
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
        updatedBy: requestorUid || 'admin',
      }, { merge: true });

      currentBatchCount++;
      if (currentBatchCount === batchSize) {
        batches.push(currentBatch);
        currentBatch = db.batch();
        currentBatchCount = 0;
      }
    }

    if (currentBatchCount > 0) {
      batches.push(currentBatch);
    }

    for (const batch of batches) {
      await batch.commit();
    }

    // Soft-delete any active products omitted from the CSV upload
    let softDeletedCount = 0;
    try {
      const existingProductsSnap = await db.collection('products').where('isActive', '==', true).get();
      let deleteBatch = db.batch();
      let deleteBatchCount = 0;
      const deleteBatches: FirebaseFirestore.WriteBatch[] = [];

      for (const doc of existingProductsSnap.docs) {
        if (!importedIds.has(doc.id)) {
          deleteBatch.update(doc.ref, {
            isActive: false,
            updatedAt: FieldValue.serverTimestamp(),
            lastUpdatedAt: FieldValue.serverTimestamp(),
          });
          deleteBatchCount++;
          softDeletedCount++;

          if (deleteBatchCount === batchSize) {
            deleteBatches.push(deleteBatch);
            deleteBatch = db.batch();
            deleteBatchCount = 0;
          }
        }
      }

      if (deleteBatchCount > 0) {
        deleteBatches.push(deleteBatch);
      }

      for (const batch of deleteBatches) {
        await batch.commit();
      }
    } catch (softDeleteErr: any) {
      console.warn('Warning during soft-deleting missing products:', softDeleteErr);
    }

    return NextResponse.json({
      success: true,
      message: `Successfully imported ${importedIds.size} products${softDeletedCount > 0 ? ` (${softDeletedCount} inactive)` : ''}.`,
      processedCount: importedIds.size,
      softDeletedCount,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error: any) {
    console.error('Error in bulk import products API:', error);
    return NextResponse.json(
      { success: false, message: error?.message || 'Failed to import products' },
      { status: 500 }
    );
  }
}

