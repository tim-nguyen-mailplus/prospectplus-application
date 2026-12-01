import type { Firestore } from 'firebase-admin/firestore';

export type InvoiceActivitySource =
  | 'app_ui'
  | 'api'
  | 'bulk_import'
  | 'monthly_completion'
  | 'system_cron';

export type InvoiceActivityType =
  | 'Created'
  | 'Update'
  | 'Payment'
  | 'Credit Memo'
  | 'Note'
  | 'Import'
  | 'Sync'
  | 'Monthly Completion'
  | 'Deleted';

export interface InvoiceFieldDiff {
  field: string;
  label: string;
  oldValue: string;
  newValue: string;
}

export interface LogInvoiceActivityParams {
  companyId: string;
  invoiceId: string;
  type: InvoiceActivityType;
  source: InvoiceActivitySource;
  notes: string;
  changes?: InvoiceFieldDiff[];
  author?: string;
  authorEmail?: string;
  authorUid?: string;
  requestorUid?: string;
  metadata?: Record<string, any>;
}

const TRACKED_INVOICE_FIELDS: Array<{ key: string; label: string; isCurrency?: boolean }> = [
  { key: 'invoiceStatus', label: 'Status' },
  { key: 'status', label: 'Status' },
  { key: 'invoiceTotal', label: 'Invoice Total', isCurrency: true },
  { key: 'subTotal', label: 'Subtotal (Ex GST)', isCurrency: true },
  { key: 'taxTotal', label: 'GST', isCurrency: true },
  { key: 'amountPaid', label: 'Amount Paid', isCurrency: true },
  { key: 'amountRemaining', label: 'Balance Due', isCurrency: true },
  { key: 'creditedAmount', label: 'Credited Amount', isCurrency: true },
  { key: 'invoiceDate', label: 'Invoice Date' },
  { key: 'dueDate', label: 'Due Date' },
  { key: 'periodStartDate', label: 'Period Start' },
  { key: 'periodEndDate', label: 'Period End' },
  { key: 'customerPo', label: 'Customer PO' },
  { key: 'poNumber', label: 'Customer PO' },
  { key: 'terms', label: 'Payment Terms' },
  { key: 'customerInvoiceTerms', label: 'Payment Terms' },
  { key: 'invoiceType', label: 'Invoice Type' },
  { key: 'location', label: 'Location' },
  { key: 'department', label: 'Department' },
  { key: 'billingAddress', label: 'Billing Address' },
  { key: 'companyAbn', label: 'Company ABN' },
  { key: 'maapBankAcctNo', label: 'MAAP Bank Acct' },
  { key: 'fuelSurchargePercent', label: 'Fuel Surcharge %' },
  { key: 'fuelSurchargeAmount', label: 'Fuel Surcharge $', isCurrency: true },
  { key: 'invoiceURL', label: 'NetSuite URL' },
  { key: 'syncedWithNetSuite', label: 'NetSuite Synced' },
  { key: 'isLocked', label: 'Locked' },
];

const IGNORED_GENERIC_KEYS = new Set([
  'updatedAt',
  'createdAt',
  'items',
  'lineItems',
  'id',
  'companyId',
  'lastSyncedAt',
  'syncedAt',
]);

function formatDiffValue(val: unknown, isCurrency = false): string {
  if (val === undefined || val === null || val === '') return '—';
  if (typeof val === 'boolean') return val ? 'Yes' : 'No';
  if (isCurrency) {
    const num = Number(val);
    if (Number.isFinite(num)) return `$${num.toFixed(2)}`;
  }
  if (typeof val === 'object') {
    try {
      const entries = Object.entries(val as Record<string, unknown>)
        .filter(([, v]) => v !== undefined && v !== null && v !== '')
        .map(([k, v]) => `${k}: ${String(v)}`);
      return entries.length > 0 ? entries.join(', ') : '—';
    } catch {
      return String(val);
    }
  }
  return String(val).trim() || '—';
}

function getLineIdentity(item: any): string {
  const id = String(item?.itemId || item?.itemCode || item?.code || '').trim();
  const name = String(item?.service || item?.itemName || item?.description || item?.name || '').trim();
  return `${id.toLowerCase()}::${name.toLowerCase()}`;
}

function getLineLabel(item: any): string {
  return (
    String(item?.service || item?.itemName || item?.description || item?.name || item?.itemCode || 'Line Item').trim()
  );
}

function extractLineItems(data: Record<string, any> | null | undefined): any[] {
  if (!data) return [];
  if (Array.isArray(data.items) && data.items.length > 0) return data.items;
  if (Array.isArray(data.lineItems) && data.lineItems.length > 0) return data.lineItems;
  if (Array.isArray(data.items)) return data.items;
  if (Array.isArray(data.lineItems)) return data.lineItems;
  return [];
}

/**
 * Computes structured field-level and line-item diffs between two invoice snapshots.
 */
export function computeInvoiceDiff(
  beforeData: Record<string, any> | null | undefined,
  afterData: Record<string, any>
): InvoiceFieldDiff[] {
  if (!beforeData) return [];

  const diffs: InvoiceFieldDiff[] = [];
  const seenLabels = new Set<string>();
  const checkedKeys = new Set<string>();

  for (const { key, label, isCurrency } of TRACKED_INVOICE_FIELDS) {
    checkedKeys.add(key);
    if (!(key in afterData) && !(key in beforeData)) continue;

    const oldFormatted = formatDiffValue(beforeData[key], isCurrency);
    const newFormatted = formatDiffValue(afterData[key], isCurrency);
    if (oldFormatted === newFormatted) continue;

    // Avoid duplicate entries for aliased keys (e.g. status vs invoiceStatus)
    if (seenLabels.has(label)) continue;
    seenLabels.add(label);

    diffs.push({
      field: key,
      label,
      oldValue: oldFormatted,
      newValue: newFormatted,
    });
  }

  // Generic fallback for any other scalar keys present in afterData
  for (const key of Object.keys(afterData)) {
    if (checkedKeys.has(key) || IGNORED_GENERIC_KEYS.has(key)) continue;
    const oldVal = beforeData[key];
    const newVal = afterData[key];
    if (typeof newVal === 'object' && newVal !== null) continue;
    const oldFormatted = formatDiffValue(oldVal);
    const newFormatted = formatDiffValue(newVal);
    if (oldFormatted !== newFormatted) {
      diffs.push({
        field: key,
        label: key,
        oldValue: oldFormatted,
        newValue: newFormatted,
      });
    }
  }

  // Line-item comparison when items or lineItems exist in afterData
  if ('items' in afterData || 'lineItems' in afterData) {
    const beforeLines = extractLineItems(beforeData);
    const afterLines = extractLineItems(afterData);

    const beforeMap = new Map<string, any>();
    for (const item of beforeLines) {
      const ident = getLineIdentity(item);
      if (!beforeMap.has(ident)) beforeMap.set(ident, item);
    }

    const afterMap = new Map<string, any>();
    for (const item of afterLines) {
      const ident = getLineIdentity(item);
      if (!afterMap.has(ident)) afterMap.set(ident, item);
    }

    for (const [ident, afterItem] of afterMap.entries()) {
      const beforeItem = beforeMap.get(ident);
      const label = getLineLabel(afterItem);
      const afterQty = Number(afterItem?.qty ?? afterItem?.quantity ?? 1);
      const afterRate = Number(afterItem?.rate ?? 0);
      const afterAmt = Number(afterItem?.totalAmount ?? afterItem?.amount ?? afterQty * afterRate);

      if (!beforeItem) {
        diffs.push({
          field: `line:${ident}`,
          label: `Line Added: ${label}`,
          oldValue: '—',
          newValue: `Qty ${afterQty} × $${afterRate.toFixed(2)} ($${afterAmt.toFixed(2)})`,
        });
      } else {
        const beforeQty = Number(beforeItem?.qty ?? beforeItem?.quantity ?? 1);
        const beforeRate = Number(beforeItem?.rate ?? 0);
        const beforeAmt = Number(beforeItem?.totalAmount ?? beforeItem?.amount ?? beforeQty * beforeRate);

        if (
          Math.abs(beforeQty - afterQty) > 0.0001 ||
          Math.abs(beforeRate - afterRate) > 0.005 ||
          Math.abs(beforeAmt - afterAmt) > 0.005
        ) {
          diffs.push({
            field: `line:${ident}`,
            label: `Line Updated: ${label}`,
            oldValue: `Qty ${beforeQty} × $${beforeRate.toFixed(2)} ($${beforeAmt.toFixed(2)})`,
            newValue: `Qty ${afterQty} × $${afterRate.toFixed(2)} ($${afterAmt.toFixed(2)})`,
          });
        }
      }
    }

    for (const [ident, beforeItem] of beforeMap.entries()) {
      if (!afterMap.has(ident)) {
        const label = getLineLabel(beforeItem);
        const beforeQty = Number(beforeItem?.qty ?? beforeItem?.quantity ?? 1);
        const beforeRate = Number(beforeItem?.rate ?? 0);
        const beforeAmt = Number(beforeItem?.totalAmount ?? beforeItem?.amount ?? beforeQty * beforeRate);
        diffs.push({
          field: `line:${ident}`,
          label: `Line Removed: ${label}`,
          oldValue: `Qty ${beforeQty} × $${beforeRate.toFixed(2)} ($${beforeAmt.toFixed(2)})`,
          newValue: 'Removed',
        });
      }
    }
  }

  return diffs;
}

/**
 * Resolves the actor's display name and email from explicit values or Firestore users collection.
 */
async function resolveActorInfo(
  db: Firestore,
  params: LogInvoiceActivityParams
): Promise<{ author: string; authorEmail?: string; authorUid?: string }> {
  let author = String(params.author || '').trim();
  let authorEmail = String(params.authorEmail || '').trim() || undefined;
  const authorUid = String(params.authorUid || params.requestorUid || '').trim() || undefined;

  if ((!author || !authorEmail) && authorUid) {
    try {
      const userSnap = await db.collection('users').doc(authorUid).get();
      if (userSnap.exists) {
        const u = userSnap.data() || {};
        if (!author) {
          author = String(u.name || u.displayName || u.email || '').trim();
        }
        if (!authorEmail && u.email) {
          authorEmail = String(u.email).trim();
        }
      }
    } catch {
      // Non-fatal lookup failure
    }
  }

  if (!author) {
    if (params.source === 'api') author = 'API Client';
    else if (params.source === 'bulk_import') author = 'Bulk Import';
    else if (params.source === 'system_cron') author = 'System Cron';
    else if (params.source === 'monthly_completion') author = 'Monthly Invoicing';
    else author = 'System';
  }

  return { author, authorEmail, authorUid };
}

/**
 * Writes an immutable audit entry to companies/{companyId}/invoices/{invoiceId}/activity
 * and mirrors it to leads/{companyId}/invoices/{invoiceId}/activity if that mirror doc exists.
 */
export async function logInvoiceActivity(
  db: Firestore,
  params: LogInvoiceActivityParams
): Promise<string | null> {
  const cleanCompanyId = String(params.companyId || '').trim();
  const cleanInvoiceId = String(params.invoiceId || '').trim().replace(/^#/, '');
  if (!cleanCompanyId || !cleanInvoiceId) return null;

  try {
    const actor = await resolveActorInfo(db, params);
    const nowIso = new Date().toISOString();

    const payload: Record<string, any> = {
      type: params.type,
      source: params.source,
      notes: params.notes,
      author: actor.author,
      date: nowIso,
      isAutomated: params.source === 'system_cron' || params.source === 'bulk_import',
    };

    if (actor.authorEmail) payload.authorEmail = actor.authorEmail;
    if (actor.authorUid) payload.authorUid = actor.authorUid;
    if (params.changes && params.changes.length > 0) payload.changes = params.changes;
    if (params.metadata) payload.metadata = params.metadata;

    const compInvRef = db
      .collection('companies')
      .doc(cleanCompanyId)
      .collection('invoices')
      .doc(cleanInvoiceId);

    const leadInvRef = db
      .collection('leads')
      .doc(cleanCompanyId)
      .collection('invoices')
      .doc(cleanInvoiceId);

    const [compSnap, leadSnap] = await Promise.all([
      compInvRef.get().catch(() => null),
      leadInvRef.get().catch(() => null),
    ]);

    let createdId: string | null = null;

    // Always write to companies subcollection if it exists or if neither exists (primary)
    if (compSnap?.exists || !leadSnap?.exists) {
      const added = await compInvRef.collection('activity').add(payload);
      createdId = added.id;
    }

    if (leadSnap?.exists) {
      const leadAdded = await leadInvRef.collection('activity').add(payload);
      if (!createdId) createdId = leadAdded.id;
    }

    // Mirror to parent company/lead activity subcollection so it appears in the profile Activity tab
    try {
      const compDocRef = db.collection('companies').doc(cleanCompanyId);
      const leadDocRef = db.collection('leads').doc(cleanCompanyId);
      const [compDocSnap, leadDocSnap] = await Promise.all([
        compDocRef.get().catch(() => null),
        leadDocRef.get().catch(() => null),
      ]);

      const notesHasInvoiceRef = String(params.notes || '').includes(cleanInvoiceId);
      const companyActivityNotes = notesHasInvoiceRef
        ? params.notes
        : `Invoice #${cleanInvoiceId}: ${params.notes}`;

      const companyActivityPayload: Record<string, any> = {
        type: 'Update',
        notes: companyActivityNotes,
        author: actor.author,
        date: nowIso,
        source: params.source,
        invoiceId: cleanInvoiceId,
        invoiceActivityType: params.type,
        syncedWithNetSuite: false,
      };
      if (actor.authorEmail) companyActivityPayload.email = actor.authorEmail;

      if (compDocSnap?.exists) {
        await compDocRef.collection('activity').add(companyActivityPayload);
      } else if (leadDocSnap?.exists) {
        await leadDocRef.collection('activity').add(companyActivityPayload);
      }
    } catch (mirrorErr) {
      console.warn('[logInvoiceActivity] Failed to mirror to parent activity:', mirrorErr);
    }

    return createdId;
  } catch (err) {
    console.warn('[logInvoiceActivity] Failed to write invoice activity:', err);
    return null;
  }
}
