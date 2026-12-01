import { NextResponse } from 'next/server';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { z } from 'zod';
import { Lead, ServiceSelection } from '@/lib/types';
import { calculateMonthlyValue } from '@/lib/mrr';
import {
  sendInvoicingCompletionEmail,
  sendSalesFollowupInvoicingEmail,
  UninvoicedCustomerReconciliation,
} from '@/lib/invoicing-completion-email';
import { sendCSRequestNotificationEmail } from '@/lib/cancellation-email';
import { findLeadByIdOrInternalId } from '@/lib/lead-lookup';
import { canAccessCustomerInvoicing, isLostCustomerOrLead } from '@/lib/lead-permissions';
import { canCreateCustomerInvoice } from '@/lib/invoice-services-catalog';
import { logInvoiceActivity } from '@/lib/invoice-activity-server';

const db = getFirestore(adminApp);

const ReconciliationItemSchema = z.object({
  companyId: z.string(),
  companyName: z.string(),
  entityId: z.string().optional().nullable(),
  netsuiteId: z.string().optional().nullable(),
  prospectPlusId: z.string().optional().nullable(),
  action: z.enum(['no_services', 'cancel', 'accounts_assistance', 'sales_followup']),
  notes: z.string().optional().nullable(),
  issueReason: z.string().optional().nullable(),
  isMissingCustomer: z.boolean().optional().nullable(),
  salesRepAssigned: z.string().optional().nullable(),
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
  companyIds: z.array(z.string()).optional(),
  reconciliations: z.array(ReconciliationItemSchema).default([]),
});

function extractBillingYearMonthsFromInvoice(inv: Record<string, any>): string[] {
  const months = new Set<string>();
  const addParsed = (raw: any) => {
    if (!raw) return;
    if (typeof raw === 'object' && typeof raw.toDate === 'function') {
      try {
        const d = raw.toDate();
        if (d && !isNaN(d.getTime())) {
          months.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        }
      } catch {}
      return;
    }
    const str = String(raw).trim();
    if (!str) return;
    const isoMatch = str.match(/^(\d{4})-(\d{2})/);
    if (isoMatch) {
      months.add(`${isoMatch[1]}-${isoMatch[2]}`);
      return;
    }
    const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
    if (dmyMatch) {
      months.add(`${dmyMatch[3]}-${String(Number(dmyMatch[2])).padStart(2, '0')}`);
      return;
    }
    const parsed = new Date(str);
    if (!isNaN(parsed.getTime())) {
      months.add(`${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}`);
    }
  };
  addParsed(inv.periodStartDate);
  addParsed(inv.periodEndDate);
  addParsed(inv.invoiceDate);
  addParsed(inv.tranDate);
  if (typeof inv.billingMonth === 'string' && /^\d{4}-\d{2}$/.test(inv.billingMonth)) {
    months.add(inv.billingMonth);
  }
  return Array.from(months);
}

function sanitizeDocKey(val: string): string {
  return String(val || 'all')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '_');
}

function calculateServicesMRR(services: ServiceSelection[]): number {
  return calculateMonthlyValue({ services, customerStatus: 'Won' }, true);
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
      if (s.rateType === 'monthly' || s.rateType === 'per_service') {
        res.rateType = s.rateType;
      }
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
      companyIds,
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

    const noServicesCustomers: UninvoicedCustomerReconciliation[] = [];
    const cancelledCustomers: UninvoicedCustomerReconciliation[] = [];
    const accountsAssistanceCustomers: UninvoicedCustomerReconciliation[] = [];
    const salesFollowupCustomers: UninvoicedCustomerReconciliation[] = [];

    const reqUrl = new URL(request.url);
    const baseUrl = `${reqUrl.protocol}//${reqUrl.host}`;

    // Cache users for sales rep lookup if any sales_followup items exist
    let allUsersCache: Array<{ uid: string; email?: string; name?: string; displayName?: string; firstName?: string; lastName?: string }> | null = null;
    const hasSalesFollowup = reconciliations.some((r) => r.action === 'sales_followup');
    if (hasSalesFollowup) {
      try {
        const usersSnap = await db.collection('users').get();
        allUsersCache = usersSnap.docs.map((d) => ({ uid: d.id, ...(d.data() as any) }));
      } catch (uErr) {
        console.warn('[POST /api/invoices/complete-month] Could not load users for sales lookup:', uErr);
      }
    }

    const salesRepEmailsToNotify = new Set<string>();
    const salesRepUidsToNotify = new Set<string>();

    // Process each uninvoiced customer reconciliation
    for (const item of reconciliations) {
      const lookupId = item.isMissingCustomer
        ? null
        : item.companyId || item.netsuiteId || item.prospectPlusId;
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
        if (resolvedId && !item.isMissingCustomer) {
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
      } else if (item.action === 'accounts_assistance') {
        const issueReason =
          item.issueReason ||
          (item.isMissingCustomer
            ? 'Customer not listed in Invoicing Portal'
            : 'Unable to raise invoice due to a bug / system issue');

        accountsAssistanceCustomers.push({
          companyId: resolvedId,
          companyName: item.companyName,
          entityId: item.isMissingCustomer
            ? 'Missing / Unlisted'
            : item.entityId || (existingLead as any)?.entityId || resolvedId,
          action: 'accounts_assistance',
          issueReason,
          isMissingCustomer: Boolean(item.isMissingCustomer),
          notes: item.notes || '',
        });

        if (resolvedId && !item.isMissingCustomer) {
          await db
            .collection(collectionName)
            .doc(resolvedId)
            .collection('activity')
            .add({
              type: 'Invoicing Reconciliation',
              date: nowIso,
              author: submittedByName,
              notes: `Marked as "Assistance from Accounts" during ${billingMonthLabel} invoicing completion by ${submittedByName}. Issue: ${issueReason}.${item.notes ? ` Details: ${item.notes}` : ''}`,
              billingMonth,
              disposition: 'accounts_assistance',
              issueReason,
            });
        }
      } else if (item.action === 'sales_followup') {
        const issueReason =
          item.issueReason || 'Service has not yet started — needs Sales follow-up';
        const assignedSalesRep =
          item.salesRepAssigned ||
          existingLead?.salesRepAssigned ||
          existingLead?.fieldRepAssigned ||
          existingLead?.dialerAssigned ||
          existingLead?.accountManagerAssigned ||
          '';

        salesFollowupCustomers.push({
          companyId: resolvedId,
          companyName: item.companyName,
          entityId: item.entityId || (existingLead as any)?.entityId || resolvedId,
          action: 'sales_followup',
          issueReason,
          salesRepAssigned: assignedSalesRep || undefined,
          notes: item.notes || '',
        });

        // Match sales rep user to notify
        if (assignedSalesRep && allUsersCache) {
          const repTargetLower = assignedSalesRep.trim().toLowerCase();
          for (const u of allUsersCache) {
            const fullName = [u.firstName, u.lastName].filter(Boolean).join(' ').trim().toLowerCase();
            const dName = (u.displayName || u.name || '').trim().toLowerCase();
            const uEmail = (u.email || '').trim().toLowerCase();
            if (
              (repTargetLower && (fullName === repTargetLower || dName === repTargetLower || uEmail === repTargetLower)) ||
              (uEmail && repTargetLower.includes(uEmail))
            ) {
              if (u.email && u.email.includes('@')) salesRepEmailsToNotify.add(u.email.trim());
              if (u.uid) salesRepUidsToNotify.add(u.uid);
            }
          }
        }

        if (resolvedId && !item.isMissingCustomer) {
          await db
            .collection(collectionName)
            .doc(resolvedId)
            .collection('activity')
            .add({
              type: 'Invoicing Reconciliation',
              date: nowIso,
              author: submittedByName,
              notes: `Marked as "Follow-up from Sales" (Service not yet started) during ${billingMonthLabel} invoicing completion by ${submittedByName}. Reason: ${issueReason}.${item.notes ? ` Note: ${item.notes}` : ''}`,
              billingMonth,
              disposition: 'sales_followup',
              issueReason,
            });
        }
      } else if (item.action === 'cancel') {
        // Never revert or duplicate-cancel a customer that is already marked as Lost/Cancelled
        if (isLostCustomerOrLead(existingLead as any)) {
          continue;
        }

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

        // 1. Update company/lead document (preserve Signed status, store cancellation request flag separately)
        if (resolvedId) {
          await db
            .collection(collectionName)
            .doc(resolvedId)
            .set(
              {
                bucket: 'customer_success',
                customerStatus: 'Signed',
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

    // Dispatch Sales Follow-up notifications if any customers were flagged for Sales Follow-up
    if (salesFollowupCustomers.length > 0) {
      try {
        await sendSalesFollowupInvoicingEmail({
          toEmails: Array.from(salesRepEmailsToNotify),
          franchiseeName,
          franchiseeId: franchiseeId || undefined,
          billingMonth,
          billingMonthLabel,
          submittedByName,
          submittedByEmail: submittedByEmail || undefined,
          customers: salesFollowupCustomers,
          baseUrl,
        });

        // Also create in-app Bell Notifications for matched Sales Reps
        const repUids = Array.from(salesRepUidsToNotify);
        if (repUids.length > 0) {
          const customerNames = salesFollowupCustomers.map((c) => c.companyName).join(', ');
          await Promise.all(
            repUids.map((uid) =>
              db
                .collection('users')
                .doc(uid)
                .collection('notifications')
                .add({
                  title: `Sales Follow-up Needed (${franchiseeName})`,
                  message: `${franchiseeName} flagged ${salesFollowupCustomers.length} customer(s) (${customerNames}) during ${billingMonthLabel} invoicing because service has not yet started.`,
                  type: 'sales_followup_invoicing',
                  billingMonth,
                  franchiseeName,
                  createdAt: nowIso,
                  isRead: false,
                  link: `/companies/${encodeURIComponent(salesFollowupCustomers[0].companyId)}`,
                })
                .catch((err) => console.warn('Could not write sales rep notification:', err))
            )
          );
        }
      } catch (salesErr) {
        console.error('[POST /api/invoices/complete-month] Sales follow-up notification error:', salesErr);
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
      isLocked: true,
      lockedAt: nowIso,
      totalSignedCustomers,
      invoicedCustomersCount,
      totalInvoicedAmount,
      noServicesCount: noServicesCustomers.length,
      cancelledCount: cancelledCustomers.length,
      accountsAssistanceCount: accountsAssistanceCustomers.length,
      salesFollowupCount: salesFollowupCustomers.length,
      noServicesCustomers,
      cancelledCustomers,
      accountsAssistanceCustomers,
      salesFollowupCustomers,
      reconciliations,
      updatedAt: FieldValue.serverTimestamp(),
    };

    await db
      .collection('franchisee_invoicing_completions')
      .doc(completionDocId)
      .set(completionPayload, { merge: true });

    // Lock all invoices for this territory & billingMonth so they cannot be edited or updated
    let lockedInvoicesCount = 0;
    try {
      const targetCompanyIds = new Set<string>(
        Array.isArray(companyIds) ? companyIds.filter(Boolean) : []
      );
      if (targetCompanyIds.size === 0 && franchiseeName && franchiseeName !== 'All Territories') {
        const compSnap = await db
          .collection('companies')
          .where('franchisee', '==', franchiseeName)
          .select()
          .get();
        compSnap.docs.forEach((d) => targetCompanyIds.add(d.id));
      }

      const idList = Array.from(targetCompanyIds);
      const LOCK_BATCH_SIZE = 40;
      for (let i = 0; i < idList.length; i += LOCK_BATCH_SIZE) {
        const chunk = idList.slice(i, i + LOCK_BATCH_SIZE);
        await Promise.all(
          chunk.map(async (cid) => {
            const invSnap = await db
              .collection('companies')
              .doc(cid)
              .collection('invoices')
              .get()
              .catch(() => null);
            if (!invSnap || invSnap.empty) return;
            const matchingDocs = invSnap.docs.filter((d) => {
              const data = d.data() || {};
              return extractBillingYearMonthsFromInvoice(data).includes(billingMonth);
            });
            if (matchingDocs.length === 0) return;
            const batch = db.batch();
            for (const d of matchingDocs) {
              batch.set(
                d.ref,
                {
                  isLocked: true,
                  lockedAt: nowIso,
                  lockedBy: submittedByName,
                  lockedBillingMonth: billingMonth,
                },
                { merge: true }
              );
              lockedInvoicesCount++;
            }
            await batch.commit();
            await Promise.all(
              matchingDocs.map((d) =>
                logInvoiceActivity(db, {
                  companyId: cid,
                  invoiceId: d.id,
                  type: 'Monthly Completion',
                  source: 'monthly_completion',
                  notes: `Invoice locked for completed billing month ${billingMonth}.`,
                  changes: [{ field: 'isLocked', label: 'Locked', oldValue: 'No', newValue: 'Yes' }],
                  author: submittedByName,
                })
              )
            );
          })
        );
      }
    } catch (lockErr) {
      console.warn('[POST /api/invoices/complete-month] Invoice locking warning:', lockErr);
    }

    // Send completion notification email to accounts@mailplus.com.au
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
      accountsAssistanceCustomers,
      salesFollowupCustomers,
      baseUrl,
    });

    return NextResponse.json({
      success: true,
      completionId: completionDocId,
      completion: { id: completionDocId, ...completionPayload },
      cancelledCount: cancelledCustomers.length,
      noServicesCount: noServicesCustomers.length,
      accountsAssistanceCount: accountsAssistanceCustomers.length,
      salesFollowupCount: salesFollowupCustomers.length,
      lockedInvoicesCount,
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
