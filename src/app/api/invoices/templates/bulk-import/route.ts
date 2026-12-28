import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { SUPER_ADMIN_UIDS } from '@/lib/constants';
import { EXCLUDED_ACCOUNTING_UIDS } from '@/lib/lead-permissions';
import {
  STANDARD_NETSUITE_SERVICES,
  resolveServiceCatalogItem,
  areSameServiceItem,
  ServiceCatalogItem,
} from '@/lib/invoice-services-catalog';
import { normalizeFrequencyDays } from '@/lib/australian-state-holidays';
import type { CustomerInvoiceTemplate, InvoiceTemplateLine } from '@/lib/types';
import { buildFullDocRevertOp, buildMergeRevertOp, recordImportBatch } from '@/lib/import-revert-server';
import type { GenericRevertOperation } from '@/lib/import-revert-types';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

const ALLOWED_ROLES = new Set([
  'admin',
  'superadmin',
  'super admin',
  'super_admin',
  'super user',
  'finance manager',
  'finanace manager',
  'finance',
]);

async function verifyTemplateImportAccess(
  requestorUid?: string | null,
  requestorEmail?: string | null
): Promise<{
  authorized: boolean;
  uid: string;
  name: string;
  email: string;
  role: string;
}> {
  const uid = String(requestorUid || '').trim();
  const emailLower = String(requestorEmail || '').trim().toLowerCase();

  if (
    (uid && EXCLUDED_ACCOUNTING_UIDS.includes(uid)) ||
    emailLower === 'aleyna.harnett@mailplus.com.au'
  ) {
    return { authorized: false, uid, name: '', email: emailLower, role: '' };
  }

  if (!uid) {
    return { authorized: false, uid: '', name: '', email: emailLower, role: '' };
  }

  let uData: Record<string, any> = {};
  try {
    const userDoc = await db.collection('users').doc(uid).get();
    if (userDoc.exists) {
      uData = userDoc.data() || {};
    }
  } catch (err) {
    console.warn('[BulkImportTemplates] Could not fetch user doc for auth check:', err);
  }

  const resolvedEmail = String(uData.email || emailLower).trim().toLowerCase();
  if (resolvedEmail === 'aleyna.harnett@mailplus.com.au') {
    return { authorized: false, uid, name: '', email: resolvedEmail, role: '' };
  }

  const activeRole = String(
    uData.activeRole || uData.defaultRole || uData.role || ''
  )
    .trim()
    .toLowerCase();

  // Strictly block if switched into Franchisee or other non-authorized role
  if (activeRole === 'franchisee' || activeRole.includes('franchisee')) {
    return {
      authorized: false,
      uid,
      name: uData.displayName || uData.name || '',
      email: resolvedEmail,
      role: activeRole,
    };
  }

  const assignedRoles: string[] = Array.isArray(uData.assignedRoles)
    ? uData.assignedRoles.map((r: any) => String(r || '').trim().toLowerCase())
    : [];

  const isSuper =
    SUPER_ADMIN_UIDS.includes(uid) ||
    uData.isSuperAdmin === true ||
    uData.superAdmin === true;

  const hasAllowedRole =
    ALLOWED_ROLES.has(activeRole) ||
    (!activeRole && assignedRoles.some((r) => ALLOWED_ROLES.has(r))) ||
    isSuper;

  return {
    authorized: hasAllowedRole,
    uid,
    name: String(
      uData.displayName ||
      uData.name ||
      [uData.firstName, uData.lastName].filter(Boolean).join(' ') ||
      'Administrator'
    ).trim(),
    email: resolvedEmail,
    role: String(uData.activeRole || uData.role || (isSuper ? 'SuperAdmin' : 'Admin')).trim(),
  };
}

function normalizeInvoiceType(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s || s === '- None -') return 'Service';
  const lower = s.toLowerCase();
  if (
    lower === 'service' ||
    lower === 'service invoice' ||
    lower === 'serivce invoice' ||
    lower === 'serivce' ||
    lower === 'standard service'
  ) {
    return 'Service';
  }
  if (lower === 'mp products' || lower === 'mp product' || lower.includes('mp products')) {
    return 'MP Products';
  }
  if (lower === 'product' || lower === 'products') {
    return 'Product';
  }
  if (lower === 'adhoc' || lower === 'ad-hoc' || lower === 'ad hoc') {
    return 'Adhoc';
  }
  if (lower === 'consumables' || lower === 'consumable') {
    return 'Consumables';
  }
  return s;
}

function parseBoolYesNo(val: any, defaultVal: boolean): boolean {
  if (val === undefined || val === null || String(val).trim() === '') {
    return defaultVal;
  }
  if (typeof val === 'boolean') return val;
  const s = String(val).trim().toLowerCase();
  if (['yes', 'y', 'true', '1', 'included', 'include'].includes(s)) return true;
  if (['no', 'n', 'false', '0', 'excluded', 'exclude', 'none'].includes(s)) return false;
  return defaultVal;
}

function formatNormalizedFrequencyString(rawFreq: any, itemType: 'service' | 'extra'): {
  frequency: string;
  isAutoCalculated: boolean;
} {
  if (rawFreq === undefined || rawFreq === null || String(rawFreq).trim() === '') {
    if (itemType === 'extra') {
      return { frequency: 'Adhoc', isAutoCalculated: false };
    }
    return { frequency: 'Mon,Tue,Wed,Thu,Fri', isAutoCalculated: true };
  }

  const cleanStr = String(rawFreq).trim().toLowerCase();
  if (
    cleanStr === 'adhoc' ||
    cleanStr === 'ad-hoc' ||
    cleanStr === 'ad hoc' ||
    cleanStr === 'fixed' ||
    cleanStr === 'one-off' ||
    cleanStr === 'monthly' ||
    cleanStr === 'manual'
  ) {
    return { frequency: 'Adhoc', isAutoCalculated: false };
  }

  const norm = normalizeFrequencyDays(rawFreq);
  if (norm === 'Adhoc') {
    return { frequency: 'Adhoc', isAutoCalculated: false };
  }
  if (Array.isArray(norm) && norm.length > 0) {
    return { frequency: norm.join(','), isAutoCalculated: true };
  }

  return itemType === 'extra'
    ? { frequency: 'Adhoc', isAutoCalculated: false }
    : { frequency: 'Mon,Tue,Wed,Thu,Fri', isAutoCalculated: true };
}

export interface BulkTemplateImportCustomerInput {
  customerId?: string;
  companyId?: string;
  companyName?: string;
  invoiceType?: string;
  location?: string;
  department?: string;
  includeAdminFee?: boolean | string;
  includeFuelSurcharge?: boolean | string;
  lines: Array<{
    serviceCode?: string;
    itemId?: string;
    itemName?: string;
    itemCode?: string;
    itemType?: 'service' | 'extra' | string;
    frequency?: string;
    rate?: number | string;
    qty?: number | string;
    itemDetails?: string;
    description?: string;
    gstApplicable?: 'Yes' | 'No' | boolean | string;
    isAutoCalculated?: boolean;
  }>;
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      templates,
      mode = 'replace',
      requestorUid,
      requestorEmail,
    }: {
      templates: BulkTemplateImportCustomerInput[];
      mode?: 'replace' | 'merge';
      requestorUid?: string;
      requestorEmail?: string;
    } = body || {};

    const authInfo = await verifyTemplateImportAccess(requestorUid, requestorEmail);
    if (!authInfo.authorized) {
      return NextResponse.json(
        {
          success: false,
          message:
            'Unauthorized: Only Admins, SuperAdmins, and Finance Managers can import customer invoicing templates.',
        },
        { status: 403 }
      );
    }

    if (!Array.isArray(templates) || templates.length === 0) {
      return NextResponse.json(
        {
          success: false,
          message: 'No valid customer templates provided in the request payload.',
        },
        { status: 400 }
      );
    }

    // 1. Load active services catalog from Firestore + standard NetSuite services fallback
    const servicesSnap = await db.collection('services').get();
    const customCatalog: ServiceCatalogItem[] = servicesSnap.docs.map((d) => {
      const data = d.data() || {};
      const rawCat = String(data.category || '').trim();
      const isExtra =
        data.itemType === 'extra' || rawCat.toLowerCase().includes('extra');
      const code = String(data.code || data.name || d.id).trim();
      const netsuiteItemId = String(
        data.netsuiteItemId || data.itemId || data.id || d.id
      ).trim();
      const netsuiteItemName = String(
        data.netsuiteItemName || data.itemName || data.name || code
      ).trim();
      return {
        itemId: netsuiteItemId,
        code,
        itemName: netsuiteItemName,
        netsuiteItemId,
        netsuiteItemName,
        defaultRate: Number(data.basePrice ?? data.defaultRate ?? 0),
        category: rawCat || (isExtra ? 'Extras' : 'Services'),
        itemType: isExtra ? 'extra' : 'service',
        isFixedRate: Boolean(data.isFixedRate),
        gstApplicable: data.gstApplicable ?? 'Yes',
      };
    });

    const combinedCatalog: ServiceCatalogItem[] = [
      ...customCatalog,
      ...STANDARD_NETSUITE_SERVICES,
    ];

    // 2. Build lookup indexes across companies collection for fast resolution
    const companiesSnap = await db.collection('companies').get();
    const byDocId = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const byLookupKey = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();
    const byNameLower = new Map<string, FirebaseFirestore.QueryDocumentSnapshot>();

    for (const cDoc of companiesSnap.docs) {
      byDocId.set(cDoc.id, cDoc);
      byLookupKey.set(cDoc.id.toLowerCase(), cDoc);
      const cData = cDoc.data() || {};

      const candidateIds = [
        cData.entityId,
        cData.prospectPlusId,
        cData.internalId,
        cData.internalid,
        cData.customerId,
      ];
      for (const cid of candidateIds) {
        if (cid !== undefined && cid !== null && String(cid).trim() !== '') {
          byLookupKey.set(String(cid).trim().toLowerCase(), cDoc);
        }
      }

      const cName = String(cData.companyName || cData.customerName || '').trim().toLowerCase();
      if (cName && !byNameLower.has(cName)) {
        byNameLower.set(cName, cDoc);
      }
    }

    const nowIso = new Date().toISOString();
    let totalCustomersProcessed = 0;
    let createdCount = 0;
    let updatedCount = 0;
    let totalLinesImported = 0;
    const skipped: Array<{
      customerIdentifier: string;
      companyName?: string;
      reason: string;
    }> = [];

    const MAX_BATCH_OPS = 400;
    let currentBatch = db.batch();
    let currentBatchOps = 0;
    const batches: FirebaseFirestore.WriteBatch[] = [];
    const operations: GenericRevertOperation[] = [];

    const addBatchSet = (
      ref: FirebaseFirestore.DocumentReference,
      data: Record<string, any>,
      options?: FirebaseFirestore.SetOptions
    ) => {
      if (options) {
        currentBatch.set(ref, data, options);
      } else {
        currentBatch.set(ref, data);
      }
      currentBatchOps++;
      if (currentBatchOps >= MAX_BATCH_OPS) {
        batches.push(currentBatch);
        currentBatch = db.batch();
        currentBatchOps = 0;
      }
    };

    for (const item of templates) {
      totalCustomersProcessed++;
      const rawId = String(item.companyId || item.customerId || '').trim();
      const rawName = String(item.companyName || '').trim();

      let matchedDoc: FirebaseFirestore.QueryDocumentSnapshot | undefined;
      if (rawId) {
        matchedDoc =
          byDocId.get(rawId) ||
          byLookupKey.get(rawId.toLowerCase()) ||
          byLookupKey.get(rawId.replace(/^#/, '').toLowerCase());
      }
      if (!matchedDoc && rawName) {
        matchedDoc = byNameLower.get(rawName.toLowerCase());
      }

      if (!matchedDoc) {
        skipped.push({
          customerIdentifier: rawId || rawName || 'Unknown',
          companyName: rawName || undefined,
          reason: 'Customer not found in signed companies database',
        });
        continue;
      }

      if (!Array.isArray(item.lines) || item.lines.length === 0) {
        skipped.push({
          customerIdentifier: rawId || matchedDoc.id,
          companyName: rawName || matchedDoc.data()?.companyName,
          reason: 'No valid service or extra line items provided for customer',
        });
        continue;
      }

      const companyDocId = matchedDoc.id;
      const companyData = matchedDoc.data() || {};
      const resolvedCompanyName = String(
        companyData.companyName || companyData.customerName || rawName || 'Customer'
      ).trim();

      const companyServices: any[] = Array.isArray(companyData.services)
        ? companyData.services
        : [];

      const getCompanyServiceRate = (codeOrName: string): number | null => {
        const targetLower = String(codeOrName || '').trim().toLowerCase();
        if (!targetLower) return null;
        for (const s of companyServices) {
          if (!s || typeof s !== 'object') continue;
          if (areSameServiceItem(s, codeOrName, combinedCatalog)) {
            const r = Number(s.rate ?? s.price);
            if (!isNaN(r) && r > 0) return r;
          }
        }
        return null;
      };

      // Check existing template
      const existingTemplateRef = db
        .collection('companies')
        .doc(companyDocId)
        .collection('invoice_templates')
        .doc('default');
      const existingSnap = await existingTemplateRef.get();
      const existingTemplate = existingSnap.exists
        ? (existingSnap.data() as CustomerInvoiceTemplate)
        : null;

      /**
       * Checks if the customer already has specific days (e.g. Mon,Wed,Fri) selected
       * for this service on either their existing saved template or their company.services profile.
       */
      const getExistingCustomerServiceDays = (
        itemRef: { itemCode: string; itemName: string; itemId: string }
      ): string | null => {
        // 1. Check existing saved template lines first
        if (existingTemplate && Array.isArray(existingTemplate.lines)) {
          const matchedTmplLine = existingTemplate.lines.find((ex) =>
            areSameServiceItem(ex, itemRef, combinedCatalog)
          );
          if (matchedTmplLine && matchedTmplLine.frequency) {
            const norm = normalizeFrequencyDays(matchedTmplLine.frequency);
            if (Array.isArray(norm) && norm.length > 0) {
              return norm.join(',');
            }
          }
        }

        // 2. Check customer's company.services array
        for (const s of companyServices) {
          if (!s || typeof s !== 'object') continue;
          if (areSameServiceItem(s, itemRef, combinedCatalog) && s.frequency) {
            const norm = normalizeFrequencyDays(s.frequency);
            if (Array.isArray(norm) && norm.length > 0) {
              return norm.join(',');
            }
          }
        }

        return null;
      };

      // Build resolved template lines
      const builtLines: InvoiceTemplateLine[] = [];

      item.lines.forEach((rawLine, idx) => {
        const lookupRef =
          rawLine.serviceCode ||
          rawLine.itemCode ||
          rawLine.itemName ||
          rawLine.itemId ||
          '';
        const matchedCat = resolveServiceCatalogItem(
          {
            code: rawLine.serviceCode || rawLine.itemCode,
            itemName: rawLine.itemName || rawLine.serviceCode,
            itemId: rawLine.itemId,
            rate: rawLine.rate,
          },
          combinedCatalog
        );

        const stdFixedMatch = STANDARD_NETSUITE_SERVICES.find(
          (s) =>
            (matchedCat && s.itemId === matchedCat.itemId) ||
            s.code?.toLowerCase() === String(lookupRef).trim().toLowerCase() ||
            s.itemId === String(lookupRef).trim()
        );

        const resolvedItemType: 'service' | 'extra' =
          rawLine.itemType === 'extra' ||
            matchedCat?.itemType === 'extra' ||
            stdFixedMatch?.itemType === 'extra'
            ? 'extra'
            : 'service';

        const resolvedItemId = String(
          matchedCat?.netsuiteItemId ||
          matchedCat?.itemId ||
          stdFixedMatch?.itemId ||
          rawLine.itemId ||
          (resolvedItemType === 'extra' ? '10999' : '509')
        ).trim();

        const resolvedItemCode = String(
          matchedCat?.code ||
          stdFixedMatch?.code ||
          rawLine.itemCode ||
          rawLine.serviceCode ||
          rawLine.itemName ||
          'Service'
        ).trim();

        const resolvedItemName = String(
          matchedCat?.netsuiteItemName ||
          matchedCat?.itemName ||
          stdFixedMatch?.itemName ||
          rawLine.itemName ||
          resolvedItemCode
        ).trim();

        const isFixedRate =
          resolvedItemType === 'extra' &&
          Boolean(stdFixedMatch?.isFixedRate || matchedCat?.isFixedRate);

        const parsedRateInput = parseFloat(
          String(rawLine.rate ?? '').replace(/[^0-9.-]/g, '')
        );
        let resolvedRate = 0;

        if (isFixedRate && (stdFixedMatch?.defaultRate || matchedCat?.defaultRate)) {
          resolvedRate = Number(stdFixedMatch?.defaultRate ?? matchedCat?.defaultRate ?? 0);
        } else if (!isNaN(parsedRateInput) && parsedRateInput >= 0 && String(rawLine.rate ?? '').trim() !== '') {
          resolvedRate = Number(parsedRateInput.toFixed(2));
        } else {
          const compRate = getCompanyServiceRate(resolvedItemCode) ?? getCompanyServiceRate(resolvedItemName);
          if (compRate !== null) {
            resolvedRate = compRate;
          } else if (matchedCat?.defaultRate) {
            resolvedRate = Number(matchedCat.defaultRate);
          } else if (stdFixedMatch?.defaultRate) {
            resolvedRate = Number(stdFixedMatch.defaultRate);
          }
        }

        // If the customer already has days selected for this service, preserve their existing days!
        const existingSelectedDays =
          resolvedItemType === 'service'
            ? getExistingCustomerServiceDays({
              itemCode: resolvedItemCode,
              itemName: resolvedItemName,
              itemId: resolvedItemId,
            })
            : null;

        const { frequency: csvFrequency, isAutoCalculated: csvIsAutoCalc } =
          formatNormalizedFrequencyString(rawLine.frequency, resolvedItemType);

        const resolvedFrequency = existingSelectedDays || csvFrequency;
        const isAutoCalculated = existingSelectedDays ? true : csvIsAutoCalc;

        const parsedQtyInput = parseFloat(
          String(rawLine.qty ?? '').replace(/[^0-9.-]/g, '')
        );
        const resolvedQty =
          !isNaN(parsedQtyInput) && parsedQtyInput >= 0
            ? parsedQtyInput
            : isAutoCalculated
              ? 20
              : 1;

        const resolvedAmount = Number((resolvedQty * resolvedRate).toFixed(2));

        const gstRaw = String(
          rawLine.gstApplicable ?? matchedCat?.gstApplicable ?? 'Yes'
        )
          .trim()
          .toLowerCase();
        const gstApplicable: 'Yes' | 'No' =
          gstRaw === 'no' || gstRaw === 'false' || gstRaw === '0' ? 'No' : 'Yes';

        builtLines.push({
          id: `line-tmpl-${idx}-${resolvedItemId || resolvedItemCode.replace(/[^a-zA-Z0-9]/g, '')}`,
          itemId: resolvedItemId,
          itemName: resolvedItemName,
          itemCode: resolvedItemCode,
          displayName: resolvedItemName,
          itemType: resolvedItemType,
          isFixedRate,
          frequency: resolvedFrequency,
          qty: resolvedQty,
          rate: resolvedRate,
          amount: resolvedAmount,
          itemDetails: String(rawLine.itemDetails ?? rawLine.description ?? '').trim(),
          isAutoCalculated:
            rawLine.isAutoCalculated !== undefined
              ? Boolean(rawLine.isAutoCalculated) && resolvedFrequency !== 'Adhoc'
              : isAutoCalculated,
          gstApplicable,
        });
      });

      // Merge or Replace lines if existing template exists
      let finalLines: InvoiceTemplateLine[] = builtLines;
      if (mode === 'merge' && existingTemplate && Array.isArray(existingTemplate.lines)) {
        const merged = [...existingTemplate.lines];
        for (const incoming of builtLines) {
          const matchIdx = merged.findIndex(
            (ex) =>
              (ex.itemCode &&
                incoming.itemCode &&
                ex.itemCode.toLowerCase() === incoming.itemCode.toLowerCase()) ||
              (ex.itemId &&
                incoming.itemId &&
                ex.itemId === incoming.itemId &&
                ex.itemName.toLowerCase() === incoming.itemName.toLowerCase())
          );
          if (matchIdx >= 0) {
            merged[matchIdx] = {
              ...merged[matchIdx],
              ...incoming,
              id: merged[matchIdx].id || incoming.id,
            };
          } else {
            merged.push(incoming);
          }
        }
        finalLines = merged;
      }

      // Determine company-level Admin Fee applicability
      const companyNameUpper = String(companyData.companyName ?? companyData.name ?? '').trim().toUpperCase();
      const companyAdminNotApplicable =
        companyNameUpper.startsWith('SC -') ||
        String(companyData.accountAdminFeeNotApplicable ?? '').trim().toLowerCase() === 'yes' ||
        String(companyData.accountAdminFee ?? '').trim().toLowerCase() === 'no';
      const defaultIncludeAdminFee = !companyAdminNotApplicable;
      const includeAdminFee = companyAdminNotApplicable
        ? false
        : parseBoolYesNo(
          item.includeAdminFee,
          existingTemplate?.includeAdminFee ?? defaultIncludeAdminFee
        );

      // Determine Fuel Surcharge applicability
      const companyFuelDisabled =
        String(companyData.serviceFuelSurcharge ?? '').trim().toLowerCase() === 'no';
      const includeFuelSurcharge = companyFuelDisabled
        ? false
        : parseBoolYesNo(
          item.includeFuelSurcharge,
          existingTemplate?.includeFuelSurcharge ?? true
        );

      const templatePayload: CustomerInvoiceTemplate = {
        id: 'default',
        companyId: companyDocId,
        customerId: String(
          companyData.entityId ||
          companyData.prospectPlusId ||
          companyData.internalId ||
          companyData.internalid ||
          companyDocId
        ),
        companyName: resolvedCompanyName,
        invoiceType: normalizeInvoiceType(
          item.invoiceType || existingTemplate?.invoiceType || 'Service'
        ),
        location: String(
          item.location ||
          existingTemplate?.location ||
          companyData.franchisee ||
          ''
        ).trim(),
        department: String(
          item.department || existingTemplate?.department || 'Operations: Service'
        ).trim(),
        includeAdminFee,
        adminFeeQty: 1,
        adminFeeRate: 9.0,
        includeFuelSurcharge,
        lines: finalLines,
        ...(existingTemplate?.billingAddressOverride
          ? { billingAddressOverride: existingTemplate.billingAddressOverride }
          : {}),
        createdAt: existingTemplate?.createdAt || nowIso,
        updatedAt: nowIso,
        updatedBy: {
          uid: authInfo.uid,
          name: authInfo.name,
          email: authInfo.email,
          role: authInfo.role,
        },
      };

      const compDocRef = db.collection('companies').doc(companyDocId);
      operations.push(buildFullDocRevertOp(existingTemplateRef.path, existingSnap.exists ? existingSnap.data() : null));
      operations.push(
        buildMergeRevertOp(compDocRef.path, companyData, ['hasInvoiceTemplate', 'invoiceTemplateUpdatedAt'])
      );
      addBatchSet(existingTemplateRef, templatePayload);
      addBatchSet(
        compDocRef,
        {
          hasInvoiceTemplate: true,
          invoiceTemplateUpdatedAt: nowIso,
        },
        { merge: true }
      );

      // Mirror to leads collection if a document with the same ID exists
      const leadDocRef = db.collection('leads').doc(companyDocId);
      const leadSnap = await leadDocRef.get();
      if (leadSnap.exists) {
        const leadTemplateRef = leadDocRef.collection('invoice_templates').doc('default');
        const leadTemplateSnap = await leadTemplateRef.get();
        operations.push(
          buildFullDocRevertOp(leadTemplateRef.path, leadTemplateSnap.exists ? leadTemplateSnap.data() : null)
        );
        operations.push(
          buildMergeRevertOp(leadDocRef.path, leadSnap.data() || {}, [
            'hasInvoiceTemplate',
            'invoiceTemplateUpdatedAt',
          ])
        );
        addBatchSet(leadTemplateRef, templatePayload);
        addBatchSet(
          leadDocRef,
          {
            hasInvoiceTemplate: true,
            invoiceTemplateUpdatedAt: nowIso,
          },
          { merge: true }
        );
      }

      const isTemplateUpdate = Boolean(existingSnap.exists || companyData.hasInvoiceTemplate);
      const activityRef = compDocRef.collection('activity').doc();
      operations.push(buildFullDocRevertOp(activityRef.path, null));
      addBatchSet(activityRef, {
        type: 'Update',
        notes: `Invoice template ${isTemplateUpdate ? 'updated' : 'created'} via CSV Bulk Import (${finalLines.length} line items).`,
        author: authInfo.name || authInfo.email || 'Bulk Import',
        ...(authInfo.email ? { email: authInfo.email } : {}),
        date: nowIso,
        source: 'bulk_import',
        syncedWithNetSuite: false,
      });

      if (isTemplateUpdate) {
        updatedCount++;
      } else {
        createdCount++;
      }
      totalLinesImported += finalLines.length;
    }

    if (currentBatchOps > 0) {
      batches.push(currentBatch);
    }

    for (const b of batches) {
      await b.commit();
    }

    const batchId = await recordImportBatch({
      importType: 'invoice_templates',
      fileName: String(body?.fileName || '').trim() || 'invoice_templates_import.csv',
      importedBy: authInfo.name || authInfo.email || 'Admin',
      importedByEmail: authInfo.email || null,
      importedByUid: authInfo.uid,
      summary: {
        totalRows: totalCustomersProcessed,
        created: createdCount,
        updated: updatedCount,
        totalLinesImported,
        failed: skipped.length,
      },
      operations,
    });

    return NextResponse.json({
      success: true,
      batchId,
      message: `Successfully imported ${createdCount + updatedCount} customer invoice templates (${createdCount} new, ${updatedCount} updated).`,
      totalCustomersProcessed,
      createdCount,
      updatedCount,
      totalLinesImported,
      skipped,
    });
  } catch (error: any) {
    console.error('[API /api/invoices/templates/bulk-import] Error:', error);
    return NextResponse.json(
      {
        success: false,
        message: error?.message || 'Failed to bulk import customer invoice templates.',
      },
      { status: 500 }
    );
  }
}

