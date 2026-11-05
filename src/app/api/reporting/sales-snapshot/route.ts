import { NextRequest, NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore } from 'firebase-admin/firestore';
import { isManualActivity } from '@/lib/utils';

export const dynamic = 'force-dynamic';

interface CacheEntry {
  timestamp: number;
  data: any;
}

// In-memory server cache keyed by query parameters (5-minute TTL)
const memoryCacheMap = new Map<string, CacheEntry>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function parseDateString(dateVal: any): Date | null {
  if (!dateVal) return null;
  if (dateVal instanceof Date) return isNaN(dateVal.getTime()) ? null : dateVal;
  if (typeof dateVal === 'object' && typeof dateVal.toDate === 'function') {
    return dateVal.toDate();
  }
  if (typeof dateVal === 'object' && '_seconds' in dateVal) {
    return new Date(dateVal._seconds * 1000 + (dateVal._nanoseconds || 0) / 1000000);
  }
  if (typeof dateVal === 'number') {
    const d = new Date(dateVal);
    return isNaN(d.getTime()) ? null : d;
  }
  if (typeof dateVal === 'string') {
    const d = new Date(dateVal);
    return isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function sanitizeString(val: any, maxLength?: number): string {
  if (val === null || val === undefined) return '';
  let str = typeof val === 'string' ? val : String(val);
  str = str.replace(/[\t\r\v\f]/g, ' ').replace(/\n+/g, ' ');
  str = str.replace(/[\x00-\x1F\x7F]/g, '');
  str = str.replace(/[\u200B-\u200D\uFEFF]/g, '');
  str = str.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '');
  if (maxLength && str.length > maxLength) {
    str = Array.from(str).slice(0, maxLength).join('');
  }
  return str.trim();
}

// Lean Lead projection fields to prevent Datastore memory overflow and timeouts
const leadFields = [
  'companyName',
  'prospectPlusId',
  'entityId',
  'customerEntityId',
  'internalid',
  'status',
  'customerStatus',
  'bucket',
  'fieldSales',
  'wasOutbound',
  'dialerAssigned',
  'salesRepAssigned',
  'accountManagerAssigned',
  'fieldRepAssigned',
  'customerSuccessAssigned',
  'franchisee',
  'dateLeadEntered',
  'createdAt',
  'dateCreated',
  'quoteSentAt',
  'signedUpAt',
  'scfAcceptedAt',
  'trialStartedAt',
  'leadType',
  'campaign',
  'customerCampaign',
  'customerSource',
  'leadSource',
  'source',
  'inboundDetails',
  'services',
  'scfLinks',
  'isDuplicate',
  'parentLeadId',
  'isZeeCreated',
  'franchiseeReviewPending',
  'createdByRole',
  'createdByUid',
  'estimatedMrr',
  'monthlyValue',
  'mrr',
  'value',
  'quoteAmount',
];

function processDoc(
  doc: FirebaseFirestore.DocumentSnapshot | FirebaseFirestore.QueryDocumentSnapshot,
  isFromCompanies = false
) {
  const data = doc.data();
  if (!data) return null;

  return {
    id: doc.id,
    prospectPlusId: data.prospectPlusId || data.id || doc.id,
    entityId: data.entityId || data.customerEntityId || data.internalid || null,
    companyName: sanitizeString(data.companyName || 'Unknown Company', 200),
    status: data.status || 'New',
    customerStatus: data.customerStatus || null,
    bucket: data.bucket || (data.fieldSales ? 'field_sales' : 'outbound'),
    fieldSales: Boolean(data.fieldSales),
    wasOutbound: Boolean(data.wasOutbound),
    dialerAssigned: sanitizeString(data.dialerAssigned, 100) || null,
    salesRepAssigned: sanitizeString(data.salesRepAssigned, 100) || null,
    accountManagerAssigned: sanitizeString(data.accountManagerAssigned, 100) || null,
    fieldRepAssigned: sanitizeString(data.fieldRepAssigned, 100) || null,
    customerSuccessAssigned: sanitizeString(data.customerSuccessAssigned, 100) || null,
    franchisee: sanitizeString(data.franchisee, 100) || null,
    dateLeadEntered: data.dateLeadEntered || data.createdAt || data.dateCreated || null,
    createdAt: data.createdAt || data.dateLeadEntered || null,
    quoteSentAt: data.quoteSentAt || null,
    signedUpAt: data.signedUpAt || null,
    scfAcceptedAt: data.scfAcceptedAt || null,
    trialStartedAt: data.trialStartedAt || null,
    leadType: data.leadType || 'Standard',
    campaign: (() => {
      const rawCamp = data.campaign || (data as any).customerCampaign || null;
      const rawSrc = data.customerSource || data.leadSource || data.source || '';
      if (typeof rawSrc === 'string' && rawSrc.trim().toLowerCase().includes('website') && (!rawCamp || String(rawCamp).trim().toLowerCase() === 'outbound')) {
        return 'Inbound';
      }
      return rawCamp;
    })(),
    customerSource: data.customerSource || data.leadSource || data.source || null,
    inboundDetails: typeof data.inboundDetails === 'object' && data.inboundDetails !== null
      ? { utmSource: sanitizeString(data.inboundDetails.utmSource, 100) }
      : null,
    services: Array.isArray(data.services) ? data.services : [],
    scfLinks: Array.isArray(data.scfLinks) ? data.scfLinks : [],
    isDuplicate: Boolean(data.isDuplicate),
    parentLeadId: data.parentLeadId || null,
    isZeeCreated: Boolean(data.isZeeCreated),
    franchiseeReviewPending: Boolean(data.franchiseeReviewPending),
    createdByRole: data.createdByRole || null,
    createdByUid: data.createdByUid || null,
    estimatedMrr: data.estimatedMrr || null,
    monthlyValue: data.monthlyValue || null,
    mrr: data.mrr || null,
    value: data.value || null,
    quoteAmount: data.quoteAmount || null,
    isFromCompaniesCollection: isFromCompanies,
    isCompany: isFromCompanies,
  };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const startDateParam = searchParams.get('startDate');
    const endDateParam = searchParams.get('endDate');
    const dateFilterType = searchParams.get('dateFilterType') || 'activityDate';
    const franchiseeParam = searchParams.get('franchisee');
    const forceRefresh = searchParams.get('refresh') === 'true';

    const now = Date.now();
    const nowDate = new Date();

    // Default rolling window: current month
    let startISO = new Date(nowDate.getFullYear(), nowDate.getMonth(), 1).toISOString();
    let endISO = new Date(nowDate.getFullYear(), nowDate.getMonth() + 1, 0, 23, 59, 59, 999).toISOString();

    if (startDateParam) {
      const parsedStart = new Date(startDateParam);
      if (!isNaN(parsedStart.getTime())) {
        startISO = parsedStart.toISOString();
      }
    }

    if (endDateParam) {
      const parsedEnd = new Date(endDateParam);
      if (!isNaN(parsedEnd.getTime())) {
        endISO = parsedEnd.toISOString();
      }
    }

    const cacheKey = `${startISO}_${endISO}_${dateFilterType}_${franchiseeParam || 'all'}`;
    const cachedEntry = memoryCacheMap.get(cacheKey);

    if (!forceRefresh && cachedEntry && (now - cachedEntry.timestamp < CACHE_TTL_MS)) {
      return NextResponse.json({
        success: true,
        cached: true,
        cachedAt: new Date(cachedEntry.timestamp).toISOString(),
        data: cachedEntry.data,
      });
    }

    const db = getFirestore(adminApp);

    // Fast-path: Franchisee Query (single or multiple)
    if (franchiseeParam) {
      const franchisees = franchiseeParam.split(',').map(f => f.trim()).filter(Boolean);
      
      let leadsPromise;
      let compPromise;
      if (franchisees.length === 1) {
        leadsPromise = db.collection('leads')
          .where('franchisee', '==', franchisees[0])
          .select(...leadFields)
          .get();
        compPromise = db.collection('companies')
          .where('franchisee', '==', franchisees[0])
          .select(...leadFields)
          .get();
      } else {
        leadsPromise = db.collection('leads')
          .where('franchisee', 'in', franchisees.slice(0, 30))
          .select(...leadFields)
          .get();
        compPromise = db.collection('companies')
          .where('franchisee', 'in', franchisees.slice(0, 30))
          .select(...leadFields)
          .get();
      }

      const [leadsSnap, companiesSnap] = await Promise.all([leadsPromise, compPromise]);

      const leadMap = new Map<string, any>();
      const leadItems: { id: string; coll: string }[] = [];

      leadsSnap.docs.forEach(doc => {
        const p = processDoc(doc, false);
        if (p) {
          leadMap.set(doc.id, p);
          leadItems.push({ id: doc.id, coll: 'leads' });
        }
      });
      companiesSnap.docs.forEach(doc => {
        const p = processDoc(doc, true);
        if (p) {
          leadMap.set(doc.id, p);
          leadItems.push({ id: doc.id, coll: 'companies' });
        }
      });

      const validActivities: any[] = [];
      const validAppointments: any[] = [];

      // Fetch subcollections directly for franchisee leads (orders of magnitude faster than full-db collectionGroup scans)
      const subcollBatchSize = 50;
      for (let i = 0; i < leadItems.length; i += subcollBatchSize) {
        const chunk = leadItems.slice(i, i + subcollBatchSize);
        const chunkResults = await Promise.all(chunk.map(async item => {
          const [actSnap, apptSnap] = await Promise.all([
            db.collection(item.coll).doc(item.id).collection('activity').get().catch(() => ({ docs: [] })),
            db.collection(item.coll).doc(item.id).collection('appointments').get().catch(() => ({ docs: [] })),
          ]);

          const acts = actSnap.docs
            .map(doc => {
              const d = doc.data() || {};
              return { id: doc.id, leadId: item.id, ...d } as any;
            })
            .filter((a: any) => {
              if (!a.date || a.date < startISO || a.date > endISO) return false;
              if (!isManualActivity(a)) return false;
              const author = (a.author || '').trim().toLowerCase();
              if (!author || author === 'system' || author === 'api' || author === 'prospectplus' || author.includes('automated')) {
                return false;
              }
              return true;
            })
            .map((a: any) => {
              let cleanNotes = '';
              if (a.notes) {
                const match = a.notes.match(/Status changed to [^(]+/i);
                if (match) {
                  cleanNotes = match[0].trim();
                } else {
                  cleanNotes = sanitizeString(a.notes, 60);
                }
              }
              return {
                id: a.id,
                leadId: a.leadId,
                type: a.type || 'Note',
                date: a.date || '',
                author: sanitizeString(a.author, 60),
                notes: cleanNotes,
              };
            });

          const appts = apptSnap.docs
            .map(doc => {
              const d = doc.data() || {};
              return { id: doc.id, leadId: item.id, ...d } as any;
            })
            .filter((a: any) => {
              const dStr = a.duedate || a.starttime || a.date || '';
              return dStr && dStr >= startISO && dStr <= endISO;
            })
            .map((a: any) => ({
              id: a.id,
              leadId: a.leadId,
              duedate: a.duedate || a.starttime || a.date || '',
              starttime: a.starttime || '',
              notes: sanitizeString(a.notes || a.title, 60),
            }));

          return { acts, appts };
        }));

        chunkResults.forEach(r => {
          validActivities.push(...r.acts);
          validAppointments.push(...r.appts);
        });
      }

      // Check invoices for cohort realization for franchisee converted accounts
      const cohortMonthsCount = parseInt(searchParams.get('cohortMonthsCount') || '1', 10) || 1;
      const refDate = new Date(startISO);
      const prevMonthStart = new Date(refDate.getFullYear(), refDate.getMonth() - cohortMonthsCount, 1);
      const prevMonthEnd = new Date(refDate.getFullYear(), refDate.getMonth(), 0, 23, 59, 59, 999);

      const cohortConvertedLeads = Array.from(leadMap.values()).filter(l => {
        const status = l.customerStatus || l.status || '';
        const isSigned = ['Won', 'Signed', 'Customer'].includes(status) || !!l.signedUpAt;
        if (!isSigned) return false;
        const signedDate = parseDateString(l.signedUpAt || l.dateLeadEntered);
        return signedDate && signedDate >= prevMonthStart && signedDate <= prevMonthEnd;
      });

      const cohortInvoices: any[] = [];
      if (cohortConvertedLeads.length > 0) {
        const invoicePromises = cohortConvertedLeads.slice(0, 50).map(async (lead) => {
          const collectionName = lead.isFromCompaniesCollection ? 'companies' : 'leads';
          try {
            const invSnap = await db
              .collection(collectionName)
              .doc(lead.id)
              .collection('invoices')
              .limit(20)
              .get();
            return invSnap.docs.map(doc => ({
              id: doc.id,
              parentId: lead.id,
              invoiceDate: doc.data().invoiceDate || null,
              amount: doc.data().amount || doc.data().total || 0,
              status: doc.data().status || null,
            }));
          } catch {
            return [];
          }
        });

        const invResults = await Promise.all(invoicePromises);
        invResults.forEach(invArr => cohortInvoices.push(...invArr));
      }

      const resultData = {
        leads: Array.from(leadMap.values()),
        activities: validActivities,
        appointments: validAppointments,
        invoices: cohortInvoices,
      };

      memoryCacheMap.set(cacheKey, { timestamp: now, data: resultData });
      return NextResponse.json({ success: true, data: resultData });
    }

    // Company-wide Snapshot Query
    const [activitiesSnap, apptsSnap] = await Promise.all([
      db.collectionGroup('activity')
        .where('type', 'in', ['Call', 'Email', 'Note', 'Meeting', 'Task'])
        .where('date', '>=', startISO)
        .where('date', '<=', endISO)
        .select('date', 'type', 'author', 'notes', 'isAutomated', 'automated', 'isSystem', 'channel', 'source')
        .get()
        .catch(async (err) => {
          console.warn('[Sales Snapshot API] type-filtered activity query warning, attempting date fallback:', err);
          return db.collectionGroup('activity')
            .where('date', '>=', startISO)
            .where('date', '<=', endISO)
            .select('date', 'type', 'author', 'notes', 'isAutomated', 'automated', 'isSystem', 'channel', 'source')
            .limit(8000)
            .get()
            .catch(() => ({ docs: [] }));
        }),
      db.collectionGroup('appointments')
        .where('duedate', '>=', startISO)
        .where('duedate', '<=', endISO)
        .select('date', 'duedate', 'starttime', 'author', 'createdBy', 'notes', 'title')
        .get()
        .catch(err => {
          console.warn('[Sales Snapshot API] appointments query error:', err);
          return { docs: [] };
        }),
    ]);

    const validActivities: any[] = [];
    const activeLeadIds = new Set<string>();

    activitiesSnap.docs.forEach(doc => {
      const data = doc.data();
      if (!isManualActivity(data)) return;

      const author = (data.author || '').trim().toLowerCase();
      if (!author || author === 'system' || author === 'api' || author === 'prospectplus' || author.includes('automated')) {
        return;
      }

      const parentId = doc.ref.parent?.parent?.id;
      if (!parentId) return;

      activeLeadIds.add(parentId);

      let cleanNotes = '';
      if (data.notes) {
        const match = data.notes.match(/Status changed to [^(]+/i);
        if (match) {
          cleanNotes = match[0].trim();
        } else {
          cleanNotes = sanitizeString(data.notes, 60);
        }
      }

      validActivities.push({
        id: doc.id,
        leadId: parentId,
        type: data.type || 'Note',
        date: data.date || '',
        author: sanitizeString(data.author, 60),
        notes: cleanNotes,
      });
    });

    const validAppointments: any[] = [];
    apptsSnap.docs.forEach(doc => {
      const parentId = doc.ref.parent?.parent?.id;
      if (!parentId) return;
      activeLeadIds.add(parentId);
      const data = doc.data();
      validAppointments.push({
        id: doc.id,
        leadId: parentId,
        duedate: data.duedate || data.starttime || data.date || '',
        starttime: data.starttime || '',
        notes: sanitizeString(data.notes || data.title, 60),
      });
    });

    const leadMap = new Map<string, any>();

    if (dateFilterType === 'activityDate') {
      const leadIdArray = Array.from(activeLeadIds);
      if (leadIdArray.length > 0) {
        const leadRefs = leadIdArray.map(id => db.collection('leads').doc(id));
        const companyRefs = leadIdArray.map(id => db.collection('companies').doc(id));

        const batchSize = 250;
        const allBatches: Promise<FirebaseFirestore.DocumentSnapshot[]>[] = [];
        for (let i = 0; i < leadRefs.length; i += batchSize) {
          allBatches.push(db.getAll(...leadRefs.slice(i, i + batchSize)));
        }
        for (let i = 0; i < companyRefs.length; i += batchSize) {
          allBatches.push(db.getAll(...companyRefs.slice(i, i + batchSize)));
        }

        const batchResults = await Promise.all(allBatches);
        batchResults.forEach((docSnaps, bIdx) => {
          const isCompanyBatch = bIdx >= Math.ceil(leadRefs.length / batchSize);
          docSnaps.forEach(docSnap => {
            if (docSnap.exists) {
              const p = processDoc(docSnap, isCompanyBatch);
              if (p) {
                if (isCompanyBatch) {
                  leadMap.set(docSnap.id, p);
                } else if (!leadMap.has(docSnap.id)) {
                  leadMap.set(docSnap.id, p);
                }
              }
            }
          });
        });
      }

      // Also fetch leads created/entered within the selected date range
      const [leadsCreatedSnap, companiesCreatedSnap] = await Promise.all([
        db.collection('leads')
          .where('dateLeadEntered', '>=', startISO)
          .where('dateLeadEntered', '<=', endISO)
          .select(...leadFields)
          .get()
          .catch(() => ({ docs: [] })),
        db.collection('companies')
          .where('dateLeadEntered', '>=', startISO)
          .where('dateLeadEntered', '<=', endISO)
          .select(...leadFields)
          .get()
          .catch(() => ({ docs: [] })),
      ]);

      leadsCreatedSnap.docs.forEach(doc => {
        if (!leadMap.has(doc.id)) {
          const p = processDoc(doc, false);
          if (p) leadMap.set(doc.id, p);
        }
      });
      companiesCreatedSnap.docs.forEach(doc => {
        if (!leadMap.has(doc.id)) {
          const p = processDoc(doc, true);
          if (p) leadMap.set(doc.id, p);
        }
      });
    } else {
      // Direct field queries bounded by startISO and endISO
      const [leadsSnap, companiesSnap] = await Promise.all([
        db.collection('leads')
          .where(dateFilterType, '>=', startISO)
          .where(dateFilterType, '<=', endISO)
          .select(...leadFields)
          .get()
          .catch(() => ({ docs: [] })),
        db.collection('companies')
          .where(dateFilterType, '>=', startISO)
          .where(dateFilterType, '<=', endISO)
          .select(...leadFields)
          .get()
          .catch(() => ({ docs: [] })),
      ]);

      leadsSnap.docs.forEach(doc => {
        const p = processDoc(doc, false);
        if (p) leadMap.set(doc.id, p);
      });
      companiesSnap.docs.forEach(doc => {
        const p = processDoc(doc, true);
        if (p) leadMap.set(doc.id, p);
      });

      // Also fetch missing leads referenced by activities/appointments
      const missingLeadIds = Array.from(activeLeadIds).filter(id => !leadMap.has(id));
      if (missingLeadIds.length > 0) {
        const leadRefs = missingLeadIds.map(id => db.collection('leads').doc(id));
        const companyRefs = missingLeadIds.map(id => db.collection('companies').doc(id));
        const batchSize = 250;
        const allBatches: Promise<FirebaseFirestore.DocumentSnapshot[]>[] = [];
        for (let i = 0; i < leadRefs.length; i += batchSize) {
          allBatches.push(db.getAll(...leadRefs.slice(i, i + batchSize)));
        }
        for (let i = 0; i < companyRefs.length; i += batchSize) {
          allBatches.push(db.getAll(...companyRefs.slice(i, i + batchSize)));
        }
        const batchResults = await Promise.all(allBatches);
        batchResults.forEach((docSnaps, bIdx) => {
          const isCompanyBatch = bIdx >= Math.ceil(leadRefs.length / batchSize);
          docSnaps.forEach(docSnap => {
            if (docSnap.exists) {
              const p = processDoc(docSnap, isCompanyBatch);
              if (p && !leadMap.has(docSnap.id)) {
                leadMap.set(docSnap.id, p);
              }
            }
          });
        });
      }
    }

    // Cohort Invoices Realization
    // Instead of querying all invoices across the entire database,
    // fetch invoices only for converted cohort leads (usually 10-50 accounts)
    const cohortMonthsCount = parseInt(searchParams.get('cohortMonthsCount') || '1', 10) || 1;
    const refDate = new Date(startISO);
    const prevMonthStart = new Date(refDate.getFullYear(), refDate.getMonth() - cohortMonthsCount, 1);
    const prevMonthEnd = new Date(refDate.getFullYear(), refDate.getMonth(), 0, 23, 59, 59, 999);

    const cohortConvertedLeads = Array.from(leadMap.values()).filter(l => {
      const status = l.customerStatus || l.status || '';
      const isSigned = ['Won', 'Signed', 'Customer'].includes(status) || !!l.signedUpAt;
      if (!isSigned) return false;
      const signedDate = parseDateString(l.signedUpAt || l.dateLeadEntered);
      return signedDate && signedDate >= prevMonthStart && signedDate <= prevMonthEnd;
    });

    const cohortInvoices: any[] = [];
    if (cohortConvertedLeads.length > 0) {
      const invoicePromises = cohortConvertedLeads.slice(0, 100).map(async (lead) => {
        const collectionName = lead.isFromCompaniesCollection ? 'companies' : 'leads';
        try {
          const invSnap = await db
            .collection(collectionName)
            .doc(lead.id)
            .collection('invoices')
            .where('invoiceDate', '>=', prevMonthStart.toISOString().slice(0, 10))
            .get();
          return invSnap.docs.map(doc => ({
            id: doc.id,
            parentId: lead.id,
            invoiceDate: doc.data().invoiceDate || null,
            amount: doc.data().amount || doc.data().total || 0,
            status: doc.data().status || null,
          }));
        } catch {
          try {
            const invSnap = await db
              .collection(collectionName)
              .doc(lead.id)
              .collection('invoices')
              .limit(20)
              .get();
            return invSnap.docs.map(doc => ({
              id: doc.id,
              parentId: lead.id,
              invoiceDate: doc.data().invoiceDate || null,
              amount: doc.data().amount || doc.data().total || 0,
              status: doc.data().status || null,
            }));
          } catch {
            return [];
          }
        }
      });

      const invResults = await Promise.all(invoicePromises);
      invResults.forEach(invArr => cohortInvoices.push(...invArr));
    }

    const resultData = {
      leads: Array.from(leadMap.values()),
      activities: validActivities,
      appointments: validAppointments,
      invoices: cohortInvoices,
    };

    memoryCacheMap.set(cacheKey, { timestamp: now, data: resultData });
    return NextResponse.json({ success: true, data: resultData });
  } catch (error: any) {
    console.error('[Sales Snapshot API Error]:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Failed to generate sales snapshot data' },
      { status: 500 }
    );
  }
}
