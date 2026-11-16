import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import {
  evaluateInvoiceUnpaid,
  resolveInvoiceDueDate,
  normalizeDateString,
  calculateDaysOverdue,
  getTodayDateString,
} from '@/lib/debt-management-server';

export const dynamic = 'force-dynamic';

const db = getFirestore(adminApp);

interface CompanyLookupInput {
  key: string;
  leadId?: string;
  prospectPlusId?: string;
  netsuiteId?: string;
  companyName?: string;
}

export interface UnpaidInvoiceSummaryItem {
  id: string;
  invoiceNumber: string;
  invoiceDate: string | null;
  dueDate: string | null;
  total: number;
  balance: number;
  status: string;
  isOverdue: boolean;
  daysOverdue: number;
}

export interface CompanyUnpaidInvoiceSummary {
  unpaidCount: number;
  overdueCount: number;
  totalUnpaidBalance: number;
  companyDocId?: string;
  invoices: UnpaidInvoiceSummaryItem[];
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json().catch(() => null);
    const rawCompanies: CompanyLookupInput[] = Array.isArray(body?.companies) ? body.companies : [];

    if (rawCompanies.length === 0) {
      return NextResponse.json({ success: true, unpaidByKey: {} });
    }

    // Deduplicate by key
    const uniqueByKey = new Map<string, CompanyLookupInput>();
    for (const item of rawCompanies) {
      if (!item?.key) continue;
      if (!uniqueByKey.has(item.key)) {
        uniqueByKey.set(item.key, item);
      }
    }

    const entries = Array.from(uniqueByKey.values());
    const today = getTodayDateString();

    // Step 1: Collect all candidate direct doc IDs and batch-check existence in `companies`
    const candidateIds = new Set<string>();
    for (const entry of entries) {
      if (entry.leadId) candidateIds.add(String(entry.leadId).trim());
      if (entry.prospectPlusId) candidateIds.add(String(entry.prospectPlusId).trim());
      if (entry.netsuiteId) candidateIds.add(String(entry.netsuiteId).trim());
    }

    const existingCompanyIds = new Set<string>();
    const candidateIdList = Array.from(candidateIds).filter(Boolean);

    const DOC_BATCH = 100;
    for (let i = 0; i < candidateIdList.length; i += DOC_BATCH) {
      const chunk = candidateIdList.slice(i, i + DOC_BATCH);
      const refs = chunk.map((id) => db.collection('companies').doc(id));
      const snaps = await db.getAll(...refs).catch(() => []);
      for (const snap of snaps) {
        if (snap && snap.exists) {
          existingCompanyIds.add(snap.id);
        }
      }
    }

    // Step 2: Resolve each entry to its company doc IDs (and fallback lead doc IDs)
    const entryCompanyDocIds = new Map<string, Set<string>>();
    const unresolvedEntries: CompanyLookupInput[] = [];

    for (const entry of entries) {
      const resolved = new Set<string>();
      for (const rawId of [entry.leadId, entry.prospectPlusId, entry.netsuiteId]) {
        const clean = rawId ? String(rawId).trim() : '';
        if (clean && existingCompanyIds.has(clean)) {
          resolved.add(clean);
        }
      }
      entryCompanyDocIds.set(entry.key, resolved);
      if (resolved.size === 0) {
        unresolvedEntries.push(entry);
      }
    }

    // Step 3: For unresolved entries, query `companies` by netsuiteId / internalid / prospectPlusId / companyName
    const RESOLVE_BATCH = 15;
    for (let i = 0; i < unresolvedEntries.length; i += RESOLVE_BATCH) {
      const chunk = unresolvedEntries.slice(i, i + RESOLVE_BATCH);
      await Promise.all(
        chunk.map(async (entry) => {
          const resolved = entryCompanyDocIds.get(entry.key)!;
          const idsToTry = Array.from(
            new Set([entry.netsuiteId, entry.leadId, entry.prospectPlusId].filter(Boolean).map((v) => String(v).trim()))
          );

          for (const idVal of idsToTry) {
            if (resolved.size > 0) break;
            for (const field of ['netsuiteId', 'internalid', 'prospectPlusId']) {
              const strSnap = await db
                .collection('companies')
                .where(field, '==', idVal)
                .limit(1)
                .get()
                .catch(() => null);
              if (strSnap && !strSnap.empty) {
                resolved.add(strSnap.docs[0].id);
                break;
              }
              if (!isNaN(Number(idVal))) {
                const numSnap = await db
                  .collection('companies')
                  .where(field, '==', Number(idVal))
                  .limit(1)
                  .get()
                  .catch(() => null);
                if (numSnap && !numSnap.empty) {
                  resolved.add(numSnap.docs[0].id);
                  break;
                }
              }
            }
          }

          if (resolved.size === 0 && entry.companyName) {
            const nameSnap = await db
              .collection('companies')
              .where('companyName', '==', entry.companyName.trim())
              .limit(1)
              .get()
              .catch(() => null);
            if (nameSnap && !nameSnap.empty) {
              resolved.add(nameSnap.docs[0].id);
            }
          }
        })
      );
    }

    // Step 4: Collect all unique companyDocIds (and fallback leadIds) to fetch invoices once per doc
    const allCompanyDocIds = new Set<string>();
    const fallbackLeadIds = new Set<string>();

    for (const entry of entries) {
      const compIds = entryCompanyDocIds.get(entry.key);
      if (compIds && compIds.size > 0) {
        compIds.forEach((id) => allCompanyDocIds.add(id));
      } else if (entry.leadId) {
        fallbackLeadIds.add(String(entry.leadId).trim());
      }
    }

    const invoicesByDocKey = new Map<string, any[]>();

    const fetchInvoicesForCollection = async (collectionName: 'companies' | 'leads', ids: string[]) => {
      const BATCH = 25;
      for (let i = 0; i < ids.length; i += BATCH) {
        const chunk = ids.slice(i, i + BATCH);
        await Promise.all(
          chunk.map(async (docId) => {
            const snap = await db
              .collection(collectionName)
              .doc(docId)
              .collection('invoices')
              .get()
              .catch(() => null);
            if (snap && !snap.empty) {
              invoicesByDocKey.set(`${collectionName}:${docId}`, snap.docs.map((d) => ({ id: d.id, ...d.data() })));
            }
          })
        );
      }
    };

    await Promise.all([
      fetchInvoicesForCollection('companies', Array.from(allCompanyDocIds)),
      fetchInvoicesForCollection('leads', Array.from(fallbackLeadIds)),
    ]);

    // Step 5: Aggregate unpaid invoices per request key
    const unpaidByKey: Record<string, CompanyUnpaidInvoiceSummary> = {};

    for (const entry of entries) {
      const compIds = Array.from(entryCompanyDocIds.get(entry.key) || []);
      const rawInvoices: any[] = [];

      for (const cid of compIds) {
        const list = invoicesByDocKey.get(`companies:${cid}`);
        if (list) rawInvoices.push(...list);
      }

      if (compIds.length === 0 && entry.leadId) {
        const list = invoicesByDocKey.get(`leads:${String(entry.leadId).trim()}`);
        if (list) rawInvoices.push(...list);
      }

      // Deduplicate invoices by invoiceInternalID / invoiceDocumentID / id
      const deduped = new Map<string, any>();
      for (const inv of rawInvoices) {
        const invKey = String(inv.invoiceInternalID || inv.invoiceDocumentID || inv.invoiceNumber || inv.id || '');
        if (invKey && !deduped.has(invKey)) {
          deduped.set(invKey, inv);
        }
      }

      const unpaidItems: UnpaidInvoiceSummaryItem[] = [];
      let totalUnpaidBalance = 0;
      let overdueCount = 0;

      for (const inv of deduped.values()) {
        const { unpaid, total, balance, status } = evaluateInvoiceUnpaid(inv);
        if (!unpaid) continue;

        const dueDate = resolveInvoiceDueDate(inv);
        const invoiceDate = normalizeDateString(inv.invoiceDate || inv.date || inv.createdAt);
        const daysOverdue = dueDate ? calculateDaysOverdue(dueDate, today) : 0;
        const isOverdue = daysOverdue > 0;

        if (isOverdue) overdueCount += 1;
        totalUnpaidBalance += balance;

        unpaidItems.push({
          id: String(inv.id || inv.invoiceInternalID || ''),
          invoiceNumber: String(inv.invoiceDocumentID || inv.invoiceNum || inv.invoiceNumber || inv.tranId || inv.id || 'Invoice'),
          invoiceDate,
          dueDate,
          total: Math.round(total * 100) / 100,
          balance: Math.round(balance * 100) / 100,
          status,
          isOverdue,
          daysOverdue,
        });
      }

      unpaidItems.sort((a, b) => b.daysOverdue - a.daysOverdue || b.balance - a.balance);

      unpaidByKey[entry.key] = {
        unpaidCount: unpaidItems.length,
        overdueCount,
        totalUnpaidBalance: Math.round(totalUnpaidBalance * 100) / 100,
        companyDocId: compIds[0],
        invoices: unpaidItems,
      };
    }

    return NextResponse.json({
      success: true,
      unpaidByKey,
    });
  } catch (error: any) {
    console.error('[CS Requests Unpaid Invoices] Error:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Failed to check unpaid invoices' },
      { status: 500 }
    );
  }
}
