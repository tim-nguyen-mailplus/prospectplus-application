import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { Lead, ServiceSelection } from '@/lib/types';
import { sendInvoicingCompletionEmail } from '@/lib/invoicing-completion-email';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import { findLeadByIdOrInternalId } from '@/lib/lead-lookup';
import { canAccessCustomerInvoicing } from '@/lib/lead-permissions';
import { canCreateCustomerInvoice } from '@/lib/invoice-services-catalog';

const db = getFirestore(adminApp);

const ReconciliationItemSchema = z.object({
  companyId: z.string(),
  companyName: z.string(),
  entityId: z.string().optional().nullable(),
  netsuiteId: z.string().optional().nullable(),
  prospectPlusId: z.string().optional().nullable(),
  action: z.enum(['no_services', 'cancel']),
  notes: z.string().optional().nullable(),
  cancellationReason: z.string().optional().nullable(),
  cancellationDate: z.string().optional().nullable(),
  cancellationTheme: z.string().optional().nullable(),
  cancellationWhy: z.string().optional().nullable(),
});

const CompleteMonthSchema = z.object({
  franchiseeName: z.string().min(1),
  franchiseeId: z.string().optional().nullable(),
  billingMonth: z.string().regex(/^\d{4}-\d{2}$/),
  billingMonthLabel: z.string().min(1),
  submittedByUid: z.string().optional().nullable(),
  submittedByName: z.string().min(1),
  submittedByEmail: z.string().optional().nullable(),
  totalSignedCustomers: z.number().int().min(0),
  invoicedCustomersCount: z.number().int().min(0),
  totalInvoicedAmount: z.number().min(0),
  reconciliations: z.array(ReconciliationItemSchema).default([]),
});

function sanitizeDocKey(val: string): string {
  return String(val || 'all')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
}

function calculateServicesMRR(services: ServiceSelection[]): number {
  if (!services || !Array.isArray(services)) return 0;
  let mrr = 0;
  for (const s of services) {
    if (!s) continue;
    const rateNum = typeof s.rate === 'number' ? s.rate : parseFloat(String(s.rate || 0));
    if (!rateNum || isNaN(rateNum)) continue;
    if (s.frequency === 'Adhoc') {
      mrr += rateNum * 1;
    } else if (Array.isArray(s.frequency)) {
      const days = s.frequency.length;
      if (days > 0) mrr += rateNum * days * 4.33;
    } else if (typeof s.frequency === 'string') {
      const freqStr = String(s.frequency);
      const match = freqStr.match(/\d+/);
      const days = match ? parseInt(match[0], 10) : 5;
      mrr += rateNum * days * 4.33;
    }
  }
  return Math.round(mrr * 100) / 100;
}

const cleanServices = (list: any[]) => {
  if (!list || !Array.isArray(list)) return [];
  return list
    .map((s) => {
      if (!s) return null;
      const res: any = {
        name: s.name || '',
        frequency: s.frequency || 'Adhoc',
      };
      const rateNum = typeof s.rate === 'number' ? s.rate : parseFloat(String(s.rate || 0));
      if (!isNaN(rateNum)) res.rate = rateNum;
      if (s.quantity !== undefined && s.quantity !== null) res.quantity = Number(s.quantity) || 1;
      if (s.id) res.id = String(s.id);
      if (s.startDate) res.startDate = String(s.startDate);
      return res;
    })
    .filter(Boolean);
};

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const franchisee = searchParams.get('franchisee') || 'all';
    const billingMonth = searchParams.get('billingMonth') || '';
    const fetchAll = searchParams.get('all') === 'true';

    if (!billingMonth) {
      return NextResponse.json({ completed: false, completion: null, completions: {}, reminders: {} });
    }

    if (fetchAll) {
      const [compSnap, remSnap] = await Promise.all([
        db
          .collection('franchisee_invoicing_completions')
          .where('billingMonth', '==', billingMonth)
          .get(),
        db
          .collection('franchisee_invoicing_reminders')
          .where('billingMonth', '==', billingMonth)
          .get()
          .catch(() => null),
      ]);

      const completions: Record<string, any> = {};
      compSnap.docs.forEach((doc) => {
        const data = doc.data();
        const key = String(data.franchiseeName || doc.id).trim().toLowerCase();
        completions[key] = { id: doc.id, ...data };
      });

      const reminders: Record<string, any> = {};
      if (remSnap) {
        remSnap.docs.forEach((doc) => {
          const data = doc.data();
          const key = String(data.franchiseeName || doc.id).trim().toLowerCase();
          reminders[key] = { id: doc.id, ...data };
        });
      }

      return NextResponse.json({
        success: true,
        billingMonth,
        completions,
        reminders,
      });
    }

    const docKey = `${sanitizeDocKey(franchisee)}_${billingMonth}`;
    const docSnap = await db.collection('franchisee_invoicing_completions').doc(docKey).get();

    if (!docSnap.exists) {
      return NextResponse.json({ completed: false, completion: null });
    }

    return NextResponse.json({
      completed: true,
      completion: { id: docSnap.id, ...docSnap.data() },
    });
  } catch (error: any) {
    console.error('[GET /api/invoices/complete-month] Error:', error);
    return NextResponse.json(
      { completed: false, error: error?.message || 'Failed to fetch completion status' },
      { status: 500 }
    );
  }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const validated = CompleteMonthSchema.parse(body);

    const {
      franchiseeName,
      franchiseeId,
      billingMonth,
      billingMonthLabel,
      submittedByUid,
      submittedByName,
      submittedByEmail,
      totalSignedCustomers,
      invoicedCustomersCount,
      totalInvoicedAmount,
      reconciliations,
    } = validated;

    // Authorization check if submittedByUid is provided
    if (submittedByUid) {
      const userSnap = await db.collection('users').doc(submittedByUid).get();
      if (userSnap.exists) {
        const userData = { uid: submittedByUid, ...userSnap.data() };
        const hasInvoicingAccess =
          canAccessCustomerInvoicing(userData as any) ||
          canCreateCustomerInvoice(userData as any);
        if (!hasInvoicingAccess) {
          return NextResponse.json(
            { error: 'Unauthorized: You do not have permission to complete monthly invoicing.' },
            { status: 403 }
          );
        }
      }
    }

    const nowIso = new Date().toISOString();
    const todayDate = nowIso.split('T')[0];

    const noServicesCustomers: Array<{
      companyId: string;
      companyName: string;
      entityId?: string;
      action: 'no_services' | 'cancel';
      notes?: string;
    }> = [];

    const cancelledCustomers: Array<{
      companyId: string;
      companyName: string;
      entityId?: string;
      action: 'no_services' | 'cancel';
      cancellationReason?: string;
      cancellationDate?: string;
      csRequestId?: string;
    }> = [];

    // Process each uninvoiced customer reconciliation
    for (const item of reconciliations) {
      const lookupId = item.companyId || item.netsuiteId || item.prospectPlusId;
      let existingLead: Lead | null = null;
      let resolvedId = item.companyId;
      let collectionName: 'companies' | 'leads' = 'companies';

      if (lookupId) {
        const found = await findLeadByIdOrInternalId(lookupId);
        if (found) {
          existingLead = found.lead;
          resolvedId = found.leadId;
          collectionName = found.collectionName;
        }
      }

      if (item.action === 'no_services') {
        noServicesCustomers.push({
          companyId: resolvedId,
          companyName: item.companyName,
          entityId: item.entityId || (existingLead as any)?.entityId || resolvedId,
          action: 'no_services',
          notes: item.notes || `No services rendered for ${billingMonthLabel}`,
        });

        // Log activity on company record
        if (resolvedId) {
          await db
            .collection(collectionName)
            .doc(resolvedId)
            .collection('activity')
            .add({
              type: 'Invoicing Reconciliation',
              date: nowIso,
              author: submittedByName,
              notes: `Marked as "No Services for ${billingMonthLabel}" during monthly invoicing completion by ${submittedByName}.${item.notes ? ` Note: ${item.notes}` : ''}`,
              billingMonth,
              disposition: 'no_services',
            });
        }
      } else if (item.action === 'cancel') {
        const cancellationReason = item.cancellationReason || 'Marked for cancellation during monthly invoicing';
        const cancellationDate = item.cancellationDate || todayDate;
        const cancellationTheme = item.cancellationTheme || 'Company Profile Request';
        const cancellationWhy = item.cancellationWhy || 'No Services / Franchisee Invoicing Reconciliation';
        const notes =
          item.notes ||
          `Cancellation requested by Franchisee (${franchiseeName} - ${submittedByName}) during ${billingMonthLabel} customer invoicing completion.`;

        const originalServices = existingLead?.services || [];
        const cleanOriginalServices = cleanServices(originalServices);
        const originalMRR = calculateServicesMRR(originalServices);
        const prospectPlusId =
          item.prospectPlusId ||
          (existingLead as any)?.prospectPlusId ||
          (existingLead as any)?.entityId ||
          resolvedId;
        const netsuiteId = item.netsuiteId || (existingLead as any)?.netsuiteId || resolvedId;

        // 1. Update company/lead document status
        if (resolvedId) {
          await db
            .collection(collectionName)
            .doc(resolvedId)
            .set(
              {
                bucket: 'customer_success',
                customerStatus: 'Cancellation Requested',
                cancellationRequested: true,
                cancellationReason,
                cancellationTheme,
                cancellationWhy,
                cancellationNotes: notes,
                cancellationdate: cancellationDate,
                cancellationType: 'Franchisee',
                cancellationCategory: 'Franchisee Invoicing Reconciliation',
              },
              { merge: true }
            );
        }

        // 2. Create CS Request document in `cs_requests` collection (feeds into /customer-success/cs-requests)
        const csReqDoc = await db.collection('cs_requests').add({
          source: 'company_profile',
          origin: 'franchisee_invoicing',
          requestType: 'cancellation',
          leadId: resolvedId,
          franchisee: (existingLead as any)?.franchisee || franchiseeName || 'Unassigned',
          prospectPlusId,
          netsuiteId,
          companyName: item.companyName,
          contactName: (existingLead as any)?.contactName || submittedByName,
          requestedBy: `${franchiseeName} (${submittedByName})`,
          capturedBy: submittedByName,
          contactEmail: (existingLead as any)?.customerServiceEmail || submittedByEmail || '',
          contactPhone: (existingLead as any)?.salesRecordPhone || '',
          requestedDate: nowIso,
          serviceChangeCategories: [],
          requestedServices: [],
          effectiveDate: cancellationDate,
          cancellationTheme,
          cancellationWhy,
          cancellationReason,
          cancellationDate,
          trueServiceCancellationDate: cancellationDate,
          cancellationType: 'Franchisee',
          attachments: [],
          notes,
          status: 'Pending',
          originalServices: cleanOriginalServices,
          originalMRR,
          processedBy: submittedByName,
          collectionName,
          billingMonth,
          createdAt: FieldValue.serverTimestamp(),
        });

        // 3. Mirror into `cancellations` collection for CS dashboard & reporting compatibility
        await db.collection('cancellations').add({
          source: 'company_profile',
          origin: 'franchisee_invoicing',
          csRequestId: csReqDoc.id,
          leadId: resolvedId,
          franchisee: (existingLead as any)?.franchisee || franchiseeName || 'Unassigned',
          prospectPlusId,
          netsuiteId,
          companyName: item.companyName,
          contactName: (existingLead as any)?.contactName || submittedByName,
          requestedBy: `${franchiseeName} (${submittedByName})`,
          capturedBy: submittedByName,
          contactEmail: (existingLead as any)?.customerServiceEmail || submittedByEmail || '',
          contactPhone: (existingLead as any)?.salesRecordPhone || '',
          requestedDate: nowIso,
          cancellationTheme,
          cancellationWhy,
          cancellationReason,
          cancellationDate,
          trueServiceCancellationDate: cancellationDate,
          cancellationType: 'Franchisee',
          attachments: [],
          notes,
          status: 'Pending',
          originalServices: cleanOriginalServices,
          originalMRR,
          processedBy: submittedByName,
          collectionName,
          billingMonth,
          createdAt: FieldValue.serverTimestamp(),
        });

        // 4. Log activity on company record
        if (resolvedId) {
          await db
            .collection(collectionName)
            .doc(resolvedId)
            .collection('activity')
            .add({
              type: 'Cancellation Request',
              date: nowIso,
              author: submittedByName,
              notes: `Cancellation requested during ${billingMonthLabel} invoicing reconciliation. Reason: ${cancellationReason}. Effective Date: ${cancellationDate}.`,
              billingMonth,
              csRequestId: csReqDoc.id,
            });
        }

        // 5. Notify CS team via standard CS Request email
        try {
          const reqUrl = new URL(request.url);
          const baseUrl = `${reqUrl.protocol}//${reqUrl.host}`;
          await sendCSRequestNotificationEmail({
            requestType: 'cancellation',
            leadId: resolvedId,
            prospectPlusId: String(prospectPlusId || ''),
            netsuiteId: String(netsuiteId || ''),
            companyName: item.companyName,
            contactName: submittedByName,
            contactEmail: submittedByEmail || '',
            requestedBy: `${franchiseeName} (${submittedByName})`,
            capturedBy: submittedByName,
            cancellationTheme,
            cancellationWhy,
            cancellationReason,
            cancellationDate,
            trueServiceCancellationDate: cancellationDate,
            notes,
            processedBy: submittedByName,
            baseUrl,
          });
        } catch (csEmailErr) {
          console.error('[POST /api/invoices/complete-month] CS email notification error:', csEmailErr);
        }

        cancelledCustomers.push({
          companyId: resolvedId,
          companyName: item.companyName,
          entityId: item.entityId || (existingLead as any)?.entityId || resolvedId,
          action: 'cancel',
          cancellationReason,
          cancellationDate,
          csRequestId: csReqDoc.id,
        });
      }
    }

    // Save completion record in `franchisee_invoicing_completions`
    const completionDocId = `${sanitizeDocKey(franchiseeName)}_${billingMonth}`;
    const completionPayload = {
      franchiseeName,
      franchiseeId: franchiseeId || null,
      billingMonth,
      billingMonthLabel,
      submittedByUid: submittedByUid || null,
      submittedByName,
      submittedByEmail: submittedByEmail || null,
      completedAt: nowIso,
      totalSignedCustomers,
      invoicedCustomersCount,
      totalInvoicedAmount,
      noServicesCount: noServicesCustomers.length,
      cancelledCount: cancelledCustomers.length,
      noServicesCustomers,
      cancelledCustomers,
      reconciliations,
      updatedAt: FieldValue.serverTimestamp(),
    };

    await db
      .collection('franchisee_invoicing_completions')
      .doc(completionDocId)
      .set(completionPayload, { merge: true });

    // Send completion notification email to accounts@mailplus.com.au
    const reqUrl = new URL(request.url);
    const baseUrl = `${reqUrl.protocol}//${reqUrl.host}`;
    const emailResult = await sendInvoicingCompletionEmail({
      franchiseeName,
      franchiseeId: franchiseeId || undefined,
      submittedByName,
      submittedByEmail: submittedByEmail || undefined,
      billingMonth,
      billingMonthLabel,
      totalSignedCustomers,
      invoicedCustomersCount,
      totalInvoicedAmount,
      noServicesCustomers,
      cancelledCustomers,
      baseUrl,
    });

    return NextResponse.json({
      success: true,
      completionId: completionDocId,
      completion: { id: completionDocId, ...completionPayload },
      cancelledCount: cancelledCustomers.length,
      noServicesCount: noServicesCustomers.length,
      emailResult,
    });
  } catch (error: any) {
    console.error('[POST /api/invoices/complete-month] Error:', error);
    return NextResponse.json(
      { error: error?.message || 'Failed to complete monthly invoicing.' },
      { status: 500 }
    );
  }
}
