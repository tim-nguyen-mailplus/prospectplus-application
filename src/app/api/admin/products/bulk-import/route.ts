import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { requireCatalogEdit } from '@/lib/catalog-auth';
import { buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';
import fs from 'fs';
import path from 'path';
import Papa from 'papaparse';

function parseNumber(val: any): number {
  if (val === undefined || val === null || val === '') return 0;
  const parsed = typeof val === 'number' ? val : parseFloat(String(val).replace(/[^0-9.-]+/g, ''));
  return isNaN(parsed) ? 0 : parsed;
}

export async function POST(req: NextRequest) {
  const { user, errorResponse } = await requireCatalogEdit(req);
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json();
    const { products: inputProducts, useBundledCsv } = body;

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
    const operations: GenericRevertOperation[] = [];
    let createdCount = 0;
    let updatedCount = 0;

    const existingAllSnap = await db.collection('products').get();
    const existingById = new Map<string, Record<string, any>>();
    existingAllSnap.forEach((doc) => {
      existingById.set(doc.id, doc.data() || {});
    });

    const WRITTEN_PRODUCT_KEYS = [
      'id',
      'internalId',
      'name',
      'displayName',
      'deliverySpeed',
      'pricePlan',
      'carrier',
      'productWeight',
      'productType',
      'salesPriceIncGst',
      'salesPriceExcGst',
      'purchasePriceExcGst',
      'partnerCommissionRate',
      'isActive',
      'updatedAt',
      'lastUpdatedAt',
      'updatedBy',
    ];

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
        updatedBy: user.uid,
      }, { merge: true });

      const existingDocData = existingById.get(rawId);
      if (existingDocData) {
        updatedCount++;
      } else {
        createdCount++;
      }
      operations.push(buildMergeRevertOp(docRef.path, existingDocData, WRITTEN_PRODUCT_KEYS));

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
          operations.push(
            buildMergeRevertOp(doc.ref.path, doc.data() || {}, ['isActive', 'updatedAt', 'lastUpdatedAt'])
          );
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

    const fileName =
      String(body?.fileName || '').trim() ||
      (useBundledCsv ? 'MPProductNonInventoryItemNewPricingPricePlansResults771.csv' : 'products_import.csv');

    const batchId = await recordImportBatch({
      importType: 'products',
      fileName,
      importedBy: user.userProfile?.displayName || user.email || user.uid,
      importedByEmail: user.email || null,
      importedByUid: user.uid,
      summary: {
        totalRows: productsToImport.length,
        created: createdCount,
        updated: updatedCount,
        softDeleted: softDeletedCount,
        failed: errors.length,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      message: `Successfully imported ${importedIds.size} products${softDeletedCount > 0 ? ` (${softDeletedCount} inactive)` : ''}.`,
      batchId,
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

