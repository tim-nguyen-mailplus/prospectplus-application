import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { z } from 'zod';
import { Invoice } from '@/lib/types';
import { computeNetInvoiceMRR, InvoiceMrrSummary } from '@/lib/cancellation-invoice-calc';

const db = getFirestore(adminApp);

const RequestItemSchema = z.object({
  customerKey: z.string().min(1),
  companyId: z.string().optional(),
  leadId: z.string().optional(),
  netsuiteId: z.string().optional(),
  prospectPlusId: z.string().optional(),
  referenceDate: z.string().optional(),
  monthsWindow: z.number().int().min(1).max(24).optional(),
});

const RequestBodySchema = z.object({
  items: z.array(RequestItemSchema).max(500),
});

function cleanRepName(val: unknown): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  const lower = trimmed.toLowerCase();
  if (!trimmed || lower === 'unassigned' || lower === 'n/a' || lower === 'none') return '';
  return trimmed;
}

async function resolveDocIdsAdmin(candidateIds: string[]): Promise<{
  docIds: string[];
  customerId?: string;
  signedUpBy?: string;
  linkedAccountManager?: string;
}> {
  const resolved = new Set<string>();
  let customerId = '';
  let signedUpBy = '';
  let linkedAccountManager = '';

  const pickCustomerId = (data: Record<string, any> | undefined) => {
    if (!data) return '';
    return String(data.entityId || data.customerEntityId || '').trim();
  };

  const extractRepInfo = (data: Record<string, any> | undefined) => {
    if (!data) return;
    if (!signedUpBy) {
      signedUpBy = cleanRepName(data.salesRepAssigned) || cleanRepName(data.fieldRepAssigned);
    }
    if (!linkedAccountManager) {
      linkedAccountManager = cleanRepName(data.accountManagerAssigned);
    }
  };

  const cleanIds = Array.from(
    new Set(candidateIds.filter((id): id is string => typeof id === 'string' && id.trim().length > 0).map((id) => id.trim()))
  );

  if (cleanIds.length === 0) {
    return { docIds: [] };
  }

  // 1. Direct document checks in parallel across all candidate IDs
  const directSnaps = await Promise.all(
    cleanIds.flatMap((cleanId) => [
      db.collection('companies').doc(cleanId).get().catch(() => null),
      db.collection('leads').doc(cleanId).get().catch(() => null),
    ])
  );

  for (const snap of directSnaps) {
    if (snap?.exists) {
      resolved.add(snap.id);
      const data = snap.data();
      if (!customerId) customerId = pickCustomerId(data);
      extractRepInfo(data);
    }
  }

  // 2. Parallel fallback query by alternate IDs only if direct lookup found nothing
  if (resolved.size === 0) {
    const searchKeys = ['netsuiteId', 'internalid', 'internalId', 'prospectPlusId', 'customerEntityId'];
    const leadKeys = ['netsuiteId', 'internalid', 'internalId'];

    const queryPromises = cleanIds.flatMap((cleanId) => {
      const numericId = !isNaN(Number(cleanId)) ? Number(cleanId) : null;
      const compQueries = searchKeys.flatMap((key) => {
        const list = [db.collection('companies').where(key, '==', cleanId).limit(1).get().catch(() => null)];
        if (numericId !== null) {
          list.push(db.collection('companies').where(key, '==', numericId).limit(1).get().catch(() => null));
        }
        return list;
      });
      const leadQueries = leadKeys.flatMap((key) => {
        const list = [db.collection('leads').where(key, '==', cleanId).limit(1).get().catch(() => null)];
        if (numericId !== null) {
          list.push(db.collection('leads').where(key, '==', numericId).limit(1).get().catch(() => null));
        }
        return list;
      });
      return [...compQueries, ...leadQueries];
    });

    const fallbackSnaps = await Promise.all(queryPromises);
    for (const snap of fallbackSnaps) {
      if (snap && !snap.empty) {
        resolved.add(snap.docs[0].id);
        const data = snap.docs[0].data();
        if (!customerId) customerId = pickCustomerId(data);
        extractRepInfo(data);
      }
    }
  }

  return {
    docIds: Array.from(resolved),
    customerId: customerId || undefined,
    signedUpBy: signedUpBy || undefined,
    linkedAccountManager: linkedAccountManager || undefined,
  };
}

async function computeForCustomer(item: z.infer<typeof RequestItemSchema>): Promise<InvoiceMrrSummary> {
  const candidateIds = Array.from(
    new Set([item.companyId, item.leadId, item.netsuiteId, item.prospectPlusId].filter(Boolean) as string[])
  );

  if (candidateIds.length === 0) {
    return computeNetInvoiceMRR([], { referenceDate: item.referenceDate, isSignedCustomer: false });
  }

  const { docIds, customerId, signedUpBy, linkedAccountManager } = await resolveDocIdsAdmin(candidateIds);
  const targetIds = docIds.length > 0 ? docIds : candidateIds;
  const isSignedCustomer = docIds.length > 0;

  const rawInvoices: Invoice[] = [];

  await Promise.all(
    targetIds.map(async (id) => {
      const [compInvs, leadInvs] = await Promise.all([
        db.collection('companies').doc(id).collection('invoices').get().catch(() => null),
        db.collection('leads').doc(id).collection('invoices').get().catch(() => null),
      ]);

      compInvs?.forEach((d) => {
        rawInvoices.push({ id: d.id, ...d.data() } as Invoice);
      });
      leadInvs?.forEach((d) => {
        rawInvoices.push({ id: d.id, ...d.data() } as Invoice);
      });
    })
  );

  // Safety net: merge any top-level creditMemos linked to these company IDs if not already on the invoice doc
  if (rawInvoices.length > 0 && targetIds.length > 0) {
    const idSlices: string[][] = [];
    for (let i = 0; i < targetIds.length; i += 10) {
      idSlices.push(targetIds.slice(i, i + 10));
    }

    const extraCreditsByInvId = new Map<string, Array<{ creditMemoId: string; amountIncGst: number }>>();

    await Promise.all(
      idSlices.map(async (slice) => {
        const cmSnap = await db
          .collection('creditMemos')
          .where('linkedCompanyId', 'in', slice)
          .get()
          .catch(() => null);

        cmSnap?.forEach((doc) => {
          const cm = doc.data();
          const invKey = String(cm.linkedInvoiceId || cm.invoiceInternalId || '').trim();
          if (!invKey) return;
          const list = extraCreditsByInvId.get(invKey) || [];
          list.push({
            creditMemoId: String(cm.id || doc.id),
            amountIncGst: Number(cm.amountIncGst || 0),
          });
          extraCreditsByInvId.set(invKey, list);
        });
      })
    );

    if (extraCreditsByInvId.size > 0) {
      for (const inv of rawInvoices) {
        const keys = [inv.id, inv.invoiceInternalID, inv.invoiceDocumentID]
          .filter(Boolean)
          .map((k) => String(k).trim());
        const existingCMs: any[] = Array.isArray((inv as any).creditMemos) ? [...(inv as any).creditMemos] : [];
        const existingIds = new Set(existingCMs.map((c) => String(c?.creditMemoId || '')));
        let added = false;

        for (const k of keys) {
          const matches = extraCreditsByInvId.get(k);
          if (!matches) continue;
          for (const m of matches) {
            if (!existingIds.has(m.creditMemoId)) {
              existingCMs.push(m);
              existingIds.add(m.creditMemoId);
              added = true;
            }
          }
        }

        if (added) {
          (inv as any).creditMemos = existingCMs;
          (inv as any).creditAmountTotalIncGst = existingCMs.reduce(
            (s, c) => s + Number(c?.amountIncGst || 0),
            0
          );
        }
      }
    }
  }

  return {
    ...computeNetInvoiceMRR(rawInvoices, {
      referenceDate: item.referenceDate,
      isSignedCustomer,
      monthsWindow: item.monthsWindow,
    }),
    ...(customerId ? { customerId } : {}),
    signedUpBy: signedUpBy ?? null,
    linkedAccountManager: linkedAccountManager ?? null,
  };
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const parsed = RequestBodySchema.parse(body);

    const results: Record<string, InvoiceMrrSummary> = {};
    const items = parsed.items;

    const BATCH_SIZE = 12;
    for (let i = 0; i < items.length; i += BATCH_SIZE) {
      const chunk = items.slice(i, i + BATCH_SIZE);
      const chunkResults = await Promise.all(
        chunk.map(async (item) => {
          try {
            const summary = await computeForCustomer(item);
            return [item.customerKey, summary] as const;
          } catch (err) {
            console.error(`Failed to compute invoice MRR for ${item.customerKey}:`, err);
            return [
              item.customerKey,
              computeNetInvoiceMRR([], { referenceDate: item.referenceDate, isSignedCustomer: false }),
            ] as const;
          }
        })
      );

      for (const [key, summary] of chunkResults) {
        results[key] = summary;
      }
    }

    return NextResponse.json({ results });
  } catch (error: any) {
    console.error('Error in POST /api/cancellations/invoice-mrr:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to compute invoice MRR' },
      { status: 400 }
    );
  }
}
