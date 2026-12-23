import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { adminDb } from '@/services/firebase-server';
import {
  activateMailPlusCustomerOnServer,
  deactivateMailPlusCustomerOnServer,
} from '@/services/mailplus-customer-deactivation-server';
import { reactivateLocalMileCompany } from '@/services/localmile-company-service';
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy';
import { processLpoCancellationCascade } from '@/services/lpo-cancellation-cascade-server';
import { syncCsOutcomeToAccountsEnquiry } from '@/lib/accounts-enquiry-server';
import { applyCsFuelSurchargeUpdate } from '@/lib/cs-fuel-surcharge-server';
import { sendCsFuelSurchargeItEmail } from '@/lib/cs-fuel-surcharge-it-email';
import { CLEAR_CANCELLATION_FIELDS } from '@/lib/scheduled-cancellation-helper';
import { isLostStatusForSignUpSync } from '@/lib/netsuite-1900-helper';
import { syncCompanySignedToNetSuite1900 } from '@/services/netsuite-services-proxy';
import { RETENTION_STRATEGIES } from '@/lib/types';

const ALLOWED_ROLES = new Set([
  'admin',
  'superadmin',
  'super user',
  'customer success',
  'customer_success',
  'finance',
  'account manager',
  'account_manager',
]);

const ManageCancellationSchema = z.object({
  action: z.enum(['update_date_and_details', 'mark_saved', 'mark_cancelled']),
  leadId: z.string().min(1, 'leadId is required'),
  requestId: z.string().optional().nullable(),
  cancellationDate: z.string().optional().nullable(),
  cancellationThemeId: z.string().optional().nullable(),
  cancellationTheme: z.string().optional().nullable(),
  cancellationWhyId: z.string().optional().nullable(),
  cancellationCategory: z.string().optional().nullable(),
  cancellationReasonId: z.string().optional().nullable(),
  cancellationReason: z.string().optional().nullable(),
  cancellationType: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  saveStrategy: z.string().optional().nullable(),
  savedDate: z.string().optional().nullable(),
  processCommission: z.boolean().optional(),
  newFuelSurchargeRate: z.number().min(0).max(100).optional().nullable(),
  services: z.array(z.any()).optional(),
  reactivateAccess: z
    .object({
      shipmate: z.boolean().optional(),
      localMile: z.boolean().optional(),
      contactEmails: z.array(z.string()).optional(),
    })
    .optional(),
  attachments: z
    .array(
      z.object({
        name: z.string(),
        url: z.string(),
        size: z.number().optional(),
        type: z.string().optional(),
        uploadedAt: z.string().optional(),
      })
    )
    .optional(),
  userDisplayName: z.string().optional(),
  userEmail: z.string().optional(),
  callerUid: z.string().optional().nullable(),
  callerRole: z.string().optional().nullable(),
});

function getTodayDateSydney(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
}

function normalizeYmd(val?: string | null): string {
  if (!val) return '';
  return String(val).trim().substring(0, 10);
}

async function verifyCaller(uid?: string | null, role?: string | null): Promise<boolean> {
  const cleanUid = String(uid || '').trim();
  const cleanRole = String(role || '').trim().toLowerCase();

  if (cleanRole === 'franchisee') {
    return false;
  }

  if (cleanUid) {
    const userDoc = await adminDb.collection('users').doc(cleanUid).get().catch(() => null);
    if (userDoc && userDoc.exists) {
      const uData = userDoc.data() || {};
      const r = String(uData.activeRole || uData.role || '').trim().toLowerCase();
      if (r === 'franchisee') {
        return false;
      }
      if (ALLOWED_ROLES.has(r) || uData.isSuperAdmin === true || uData.isAdmin === true) {
        return true;
      }
      return false;
    }
  }

  if (cleanRole) {
    return ALLOWED_ROLES.has(cleanRole);
  }

  return false;
}

/**
 * Finds all cs_requests and cancellations docs linked to the requestId or leadId.
 */
async function resolveLinkedRequestDocs(
  leadId: string,
  requestId?: string | null
): Promise<{
  csRequestDocs: FirebaseFirestore.DocumentReference[];
  cancellationDocs: FirebaseFirestore.DocumentReference[];
}> {
  const csMap = new Map<string, FirebaseFirestore.DocumentReference>();
  const cancelMap = new Map<string, FirebaseFirestore.DocumentReference>();

  if (requestId && !String(requestId).startsWith('doc-')) {
    const cleanId = String(requestId).trim();
    const [csSnap, cancelSnap] = await Promise.all([
      adminDb.collection('cs_requests').doc(cleanId).get().catch(() => null),
      adminDb.collection('cancellations').doc(cleanId).get().catch(() => null),
    ]);
    if (csSnap?.exists) csMap.set(csSnap.id, csSnap.ref);
    if (cancelSnap?.exists) cancelMap.set(cancelSnap.id, cancelSnap.ref);
  }

  if (leadId) {
    const [csByLead, cancelByLead] = await Promise.all([
      adminDb.collection('cs_requests').where('leadId', '==', leadId).get().catch(() => null),
      adminDb.collection('cancellations').where('leadId', '==', leadId).get().catch(() => null),
    ]);

    csByLead?.docs.forEach((d) => {
      const data = d.data() || {};
      if (data.requestType === 'cancellation' || data.status === 'Cancelled' || data.status === 'Saved') {
        csMap.set(d.id, d.ref);
      }
    });
    cancelByLead?.docs.forEach((d) => {
      cancelMap.set(d.id, d.ref);
    });
  }

  return {
    csRequestDocs: Array.from(csMap.values()),
    cancellationDocs: Array.from(cancelMap.values()),
  };
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => null);
    const parsed = ManageCancellationSchema.safeParse(rawBody);

    if (!parsed.success) {
      return NextResponse.json(
        { success: false, error: parsed.error.issues[0]?.message || 'Invalid request payload' },
        { status: 400 }
      );
    }

    const data = parsed.data;
    const callerUid = req.headers.get('x-user-uid') || data.callerUid;
    const callerRole = req.headers.get('x-user-role') || data.callerRole;

    const authorized = await verifyCaller(callerUid, callerRole);
    if (!authorized) {
      return NextResponse.json(
        { success: false, error: 'Unauthorized to manage cancellation records.' },
        { status: 403 }
      );
    }

    const leadId = data.leadId.trim();
    const actor = (data.userDisplayName || data.userEmail || 'Staff User').trim();
    const nowIso = new Date().toISOString();
    const todayStr = getTodayDateSydney();
    const warnings: string[] = [];

    const compRef = adminDb.collection('companies').doc(leadId);
    const leadRef = adminDb.collection('leads').doc(leadId);
    const [compSnap, leadSnap] = await Promise.all([compRef.get(), leadRef.get()]);

    if (!compSnap.exists && !leadSnap.exists) {
      return NextResponse.json(
        { success: false, error: `Company/Lead ${leadId} not found.` },
        { status: 404 }
      );
    }

    const existingDocData = (compSnap.exists ? compSnap.data() : leadSnap.data()) || {};
    const isDocLost = (d?: Record<string, any> | null) =>
      Boolean(d) &&
      (isLostStatusForSignUpSync(d!.customerStatus) ||
        isLostStatusForSignUpSync(d!.status) ||
        isLostStatusForSignUpSync(d!.netsuiteLeadStatus));
    const wasCompanyLost =
      isDocLost(compSnap.exists ? compSnap.data() : null) ||
      isDocLost(leadSnap.exists ? leadSnap.data() : null);
    const resolvedNsId = String(
      existingDocData.netsuiteId ||
      existingDocData.internalid ||
      existingDocData.internalId ||
      (/^\d+$/.test(leadId) ? leadId : '')
    ).trim();

    const { csRequestDocs, cancellationDocs } = await resolveLinkedRequestDocs(leadId, data.requestId);

    const applyToCompanyAndLead = async (
      updates: Record<string, any>,
      activityNote: string,
      activityAttachments?: Array<{ name: string; url: string; size?: number; type?: string; uploadedAt?: string }>
    ) => {
      const hasAtts = Array.isArray(activityAttachments) && activityAttachments.length > 0;
      const activityPayload: Record<string, any> = {
        type: 'Update',
        date: nowIso,
        notes: activityNote,
        author: actor,
        syncedWithNetSuite: false,
        ...(hasAtts ? { attachments: activityAttachments } : {}),
      };
      const tasks: Promise<any>[] = [];
      if (compSnap.exists) {
        tasks.push(compRef.update(updates));
        tasks.push(compRef.collection('activity').add(activityPayload));
      }
      if (leadSnap.exists) {
        tasks.push(leadRef.update(updates));
        tasks.push(leadRef.collection('activity').add(activityPayload));
      }
      await Promise.all(tasks);
    };

    const runImmediateDeactivation = async (
      cancelDateStr: string,
      reasonInfo: {
        themeName: string;
        themeId: string;
        whyName: string;
        whyId: string;
        reasonName: string;
        reasonId: string;
        notes: string;
      }
    ) => {
      const mailplusRes = await deactivateMailPlusCustomerOnServer({
        leadId,
        nsId: resolvedNsId || undefined,
        triggeredBy: actor,
        deactivateStaff: true,
      });
      if (!mailplusRes.success) {
        warnings.push(`MailPlus deactivation: ${mailplusRes.message}`);
      }

      try {
        const nsRes = await sendFieldSalesOutcomeToNetSuite({
          leadId,
          outcome: 'Customer - Lost',
          linkedSalesRep: existingDocData.salesRepAssigned || existingDocData.accountManagerAssigned || 'Unassigned',
          processedBy: actor,
          cancellationTheme: reasonInfo.themeName,
          cancellationThemeId: reasonInfo.themeId,
          cancellationWhy: reasonInfo.whyName,
          cancellationWhyId: reasonInfo.whyId,
          cancellationReason: reasonInfo.reasonName,
          cancellationReasonId: reasonInfo.reasonId,
          cancellationDate: cancelDateStr,
          cancellationNotes: reasonInfo.notes,
        });
        if (nsRes.success) {
          const syncPayload = {
            netsuiteLeadStatus: 'Customer - Lost',
            syncedWithNetSuite: true,
            lastSyncedWithNetSuite: nowIso,
          };
          await Promise.all([
            compSnap.exists ? compRef.update(syncPayload).catch(() => {}) : Promise.resolve(),
            leadSnap.exists ? leadRef.update(syncPayload).catch(() => {}) : Promise.resolve(),
          ]);
        } else {
          warnings.push(`NetSuite sync: ${nsRes.message}`);
        }
      } catch (nsErr: any) {
        warnings.push(`NetSuite sync error: ${nsErr?.message || 'Unknown error'}`);
      }

      await processLpoCancellationCascade({
        leadId,
        nsId: resolvedNsId || undefined,
        companyName: existingDocData.companyName,
        cancellationReason: reasonInfo.reasonName || 'Customer Cancelled',
        cancelledBy: actor,
      }).catch((err: any) => {
        warnings.push(`LPO cascade warning: ${err?.message || 'Unknown error'}`);
      });
    };

    const runReactivationIfNeeded = async (reactivateAccess?: {
      shipmate?: boolean;
      localMile?: boolean;
      contactEmails?: string[];
    }): Promise<string[]> => {
      const accessSummary: string[] = [];
      const wasMailplusDeactivated = Boolean(existingDocData.mailplusCustomerDeactivated);
      const wasLost =
        existingDocData.customerStatus === 'Lost Customer' ||
        existingDocData.status === 'Lost Customer';

      const selectedEmails = Array.isArray(reactivateAccess?.contactEmails)
        ? reactivateAccess!.contactEmails
            .map((e) => String(e || '').trim().toLowerCase())
            .filter((e) => e.includes('@'))
        : undefined;

      const shouldReactivateShipmate = reactivateAccess
        ? Boolean(reactivateAccess.shipmate)
        : wasMailplusDeactivated || wasLost;

      const shouldReactivateLocalMile = reactivateAccess
        ? Boolean(reactivateAccess.localMile)
        : wasLost;

      if (shouldReactivateShipmate) {
        const mpRes = await activateMailPlusCustomerOnServer({
          leadId,
          nsId: resolvedNsId || undefined,
          triggeredBy: actor,
          activateStaff: true,
          ...(selectedEmails && selectedEmails.length > 0 ? { staffEmails: selectedEmails } : {}),
        });
        if (!mpRes.success) {
          warnings.push(`MailPlus reactivation: ${mpRes.message}`);
        } else {
          const staffActivated = mpRes.staffActivation?.activatedEmails || [];
          const staffFailed = mpRes.staffActivation?.failedEmails || [];
          if (staffFailed.length > 0) {
            warnings.push(
              `ShipMate staff reactivation failed for: ${staffFailed.join(', ')}`
            );
          }
          accessSummary.push(
            `ShipMate Reactivated${staffActivated.length > 0 ? ` (Staff: ${staffActivated.join(', ')})` : ''}`
          );
        }
      }

      if (shouldReactivateLocalMile) {
        const lmRes = await reactivateLocalMileCompany({
          companyId: leadId,
          reactivatedBy: actor,
          ...(selectedEmails && selectedEmails.length > 0
            ? { selectedContactEmails: selectedEmails }
            : {}),
        }).catch((err: any) => ({ success: false, message: err?.message || 'LocalMile reactivation failed' }));
        if (!lmRes.success && !String(lmRes.message || '').includes('does not exist in LocalMile')) {
          warnings.push(`LocalMile reactivation: ${lmRes.message}`);
        } else if (lmRes.success) {
          accessSummary.push(
            `LocalMile Reactivated${selectedEmails && selectedEmails.length > 0 ? ` (Contacts: ${selectedEmails.join(', ')})` : ''}`
          );
        }
      }

      return accessSummary;
    };

    // ---------------- ACTION 1: UPDATE DATE & DETAILS ----------------
    if (data.action === 'update_date_and_details') {
      const targetDate = normalizeYmd(data.cancellationDate);
      if (!targetDate) {
        return NextResponse.json(
          { success: false, error: 'A valid cancellationDate (YYYY-MM-DD) is required.' },
          { status: 400 }
        );
      }

      const isFuture = targetDate > todayStr;
      const previousDate = normalizeYmd(
        existingDocData.scheduledCancellation?.cancellationDate ||
        existingDocData.cancellationDate ||
        existingDocData.cancellationdate
      );
      const wasLost =
        existingDocData.customerStatus === 'Lost Customer' ||
        existingDocData.status === 'Lost Customer';

      const themeName = data.cancellationTheme ?? existingDocData.cancellationTheme ?? '';
      const themeId = data.cancellationThemeId ?? existingDocData.cancellationThemeId ?? '';
      const whyName = data.cancellationCategory ?? existingDocData.cancellationCategory ?? '';
      const whyId = data.cancellationWhyId ?? existingDocData.cancellationWhyId ?? '';
      const reasonName = data.cancellationReason ?? existingDocData.cancellationReason ?? 'Other';
      const reasonId = data.cancellationReasonId ?? existingDocData.cancellationReasonId ?? '';
      const cancelType = data.cancellationType ?? existingDocData.cancellationType ?? 'Customer';
      const notesVal = data.notes ?? existingDocData.cancellationNotes ?? '';
      const hasAttachmentsPayload = Array.isArray(data.attachments);
      const attachmentsPayload = hasAttachmentsPayload ? data.attachments! : undefined;

      const reqUpdates: Record<string, any> = {
        status: 'Cancelled',
        trueServiceCancellationDate: targetDate,
        cancellationTheme: themeName,
        cancellationThemeId: themeId,
        cancellationWhy: whyName,
        cancellationWhyId: whyId,
        cancellationReason: reasonName,
        cancellationReasonId: reasonId,
        cancellationType: cancelType,
        cancelledByFranchisee: cancelType === 'Franchisee',
        isFranchiseeCancelled: cancelType === 'Franchisee',
        notes: notesVal,
        ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
        lastEditedBy: actor,
        lastEditedAt: nowIso,
      };

      await Promise.all([
        ...csRequestDocs.map((ref) => ref.update(reqUpdates).catch(() => {})),
        ...cancellationDocs.map((ref) => ref.update(reqUpdates).catch(() => {})),
      ]);

      const docUpdates: Record<string, any> = {
        cancellationDate: targetDate,
        cancellationdate: targetDate,
        cancellationTheme: themeName,
        cancellationThemeId: themeId,
        cancellationCategory: whyName,
        cancellationWhyId: whyId,
        cancellationReason: reasonName,
        cancellationReasonId: reasonId,
        cancellationType: cancelType,
        cancelledByFranchisee: cancelType === 'Franchisee',
        isFranchiseeCancelled: cancelType === 'Franchisee',
        statusReason: reasonName,
        cancellationRequested: false,
        ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
        updatedAt: nowIso,
        ...(isFuture
          ? {
              scheduledCancellation: {
                ...(existingDocData.scheduledCancellation || {}),
                cancellationDate: targetDate,
                netsuiteId: resolvedNsId,
                companyName: existingDocData.companyName || '',
                linkedSalesRep:
                  existingDocData.salesRepAssigned ||
                  existingDocData.accountManagerAssigned ||
                  'Unassigned',
                cancellationType: cancelType,
                cancelledByFranchisee: cancelType === 'Franchisee',
                isFranchiseeCancelled: cancelType === 'Franchisee',
                cancellationTheme: themeName,
                cancellationThemeId: themeId,
                cancellationCategory: whyName,
                cancellationWhyId: whyId,
                cancellationReason: reasonName,
                cancellationReasonId: reasonId,
                notes: notesVal,
                ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
                processedBy: existingDocData.cancellationProcessedBy || actor,
                processedAt: existingDocData.cancellationProcessedAt || nowIso,
                lastEditedBy: actor,
                lastEditedAt: nowIso,
              },
              ...(wasLost
                ? {
                    customerStatus: 'Signed',
                    status: 'Won',
                    netsuiteLeadStatus: 'CUSTOMER - Signed',
                    bucket: 'customer_success',
                  }
                : {}),
            }
          : {
              customerStatus: 'Lost Customer',
              status: 'Lost Customer',
              netsuiteLeadStatus: 'Customer - Lost',
              scheduledCancellation: null,
              cancellationProcessedAt: existingDocData.cancellationProcessedAt || nowIso,
              cancellationProcessedBy: existingDocData.cancellationProcessedBy || actor,
            }),
      };

      const actNote =
        `Cancellation details updated by ${actor}.\n` +
        `Date: ${previousDate || 'N/A'} → ${targetDate} (${isFuture ? 'Scheduled for future' : 'Effective immediately'}).\n` +
        `Reason: ${themeName ? `${themeName} > ` : ''}${whyName ? `${whyName} > ` : ''}${reasonName}` +
        (notesVal ? `\nNotes: ${notesVal}` : '') +
        (attachmentsPayload && attachmentsPayload.length > 0
          ? `\nAttachments (${attachmentsPayload.length}): ${attachmentsPayload.map((a) => a.name).join(', ')}`
          : '');

      await applyToCompanyAndLead(docUpdates, actNote, attachmentsPayload);

      if (isFuture && wasLost) {
        await runReactivationIfNeeded();
        const ns1900Res = await syncCompanySignedToNetSuite1900({
          leadId,
          nsId: resolvedNsId || undefined,
          userEmail: data.userEmail || undefined,
        }).catch((err: any) => ({
          success: false,
          message: err?.message || 'Unknown error',
        }));
        if (!ns1900Res.success) {
          warnings.push(`NetSuite 1900 signCustomer: ${ns1900Res.message}`);
        }
      } else if (!isFuture && !wasLost) {
        await runImmediateDeactivation(targetDate, {
          themeName,
          themeId,
          whyName,
          whyId,
          reasonName,
          reasonId,
          notes: notesVal,
        });
      }

      return NextResponse.json({
        success: true,
        action: data.action,
        isFuture,
        newStatus: isFuture ? 'Scheduled' : 'Lost Customer',
        cancellationDate: targetDate,
        warnings,
      });
    }

    // ---------------- ACTION 2: CANCELLED -> SAVED ----------------
    if (data.action === 'mark_saved') {
      const strategy = data.saveStrategy || RETENTION_STRATEGIES[0];
      const savedDateStr = normalizeYmd(data.savedDate) || todayStr;
      const commissionFlag = Boolean(data.processCommission);
      const parsedFuelRate =
        typeof data.newFuelSurchargeRate === 'number' && !Number.isNaN(data.newFuelSurchargeRate)
          ? data.newFuelSurchargeRate
          : undefined;
      const notesVal = data.notes || '';

      const hasServicesPayload = Array.isArray(data.services);
      const hasAttachmentsPayload = Array.isArray(data.attachments);
      const attachmentsPayload = hasAttachmentsPayload ? data.attachments! : undefined;
      const reqUpdates: Record<string, any> = {
        status: 'Saved',
        saveStrategy: strategy,
        savedDate: savedDateStr,
        processCommission: commissionFlag,
        isEligibleForCommission: commissionFlag,
        ...(parsedFuelRate !== undefined ? { newFuelSurchargeRate: parsedFuelRate } : {}),
        ...(hasServicesPayload ? { updatedServices: data.services } : {}),
        ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
        notes: notesVal,
        processedBy: actor,
        processedAt: nowIso,
        lastEditedBy: actor,
        lastEditedAt: nowIso,
      };

      await Promise.all([
        ...csRequestDocs.map((ref) => ref.update(reqUpdates).catch(() => {})),
        ...cancellationDocs.map((ref) => ref.update(reqUpdates).catch(() => {})),
      ]);

      const saveUpdates: Record<string, any> = {
        ...CLEAR_CANCELLATION_FIELDS,
        ...(hasServicesPayload ? { services: data.services } : {}),
        ...(hasAttachmentsPayload && attachmentsPayload!.length > 0 ? { attachments: attachmentsPayload } : {}),
        serviceChangeRequested: false,
        status: 'Won',
        customerStatus: 'Won',
        netsuiteLeadStatus: 'CUSTOMER - Signed',
        bucket: 'customer_success',
        updatedAt: nowIso,
      };

      const actNote =
        `Cancellation Reverted — Customer Marked as Saved by ${actor}.\n` +
        `Save Strategy: ${strategy} | Saved Date: ${savedDateStr}` +
        (commissionFlag ? ' | Commission: Eligible' : '') +
        (parsedFuelRate !== undefined ? ` | New Fuel Surcharge Rate: ${parsedFuelRate}%` : '') +
        (notesVal ? `\nNotes: ${notesVal}` : '') +
        (attachmentsPayload && attachmentsPayload.length > 0
          ? `\nAttachments (${attachmentsPayload.length}): ${attachmentsPayload.map((a) => a.name).join(', ')}`
          : '');

      const accessSummary = await runReactivationIfNeeded(data.reactivateAccess);
      if (wasCompanyLost) {
        const ns1900Res = await syncCompanySignedToNetSuite1900({
          leadId,
          nsId: resolvedNsId || undefined,
          commDate: savedDateStr,
          userEmail: data.userEmail || undefined,
          createShipMateAccount: Boolean(data.reactivateAccess?.shipmate) || undefined,
          servicesOverride: hasServicesPayload ? data.services : undefined,
        }).catch((err: any) => ({
          success: false,
          message: err?.message || 'Unknown error',
        }));
        if (!ns1900Res.success) {
          warnings.push(`NetSuite 1900 signCustomer: ${ns1900Res.message}`);
        }
      }
      const fullActNote =
        accessSummary.length > 0
          ? `${actNote}\nAccess Reactivated: ${accessSummary.join(' | ')}`
          : actNote;
      await applyToCompanyAndLead(saveUpdates, fullActNote, attachmentsPayload);

      if (parsedFuelRate !== undefined) {
        try {
          await applyCsFuelSurchargeUpdate({
            leadId,
            csRequestId: csRequestDocs[0]?.id,
            requestType: 'cancellation',
            newFuelSurchargeRate: parsedFuelRate,
            effectiveDate: savedDateStr,
            reason: notesVal || strategy,
            actorName: actor,
            actorEmail: data.userEmail || '',
          });
        } catch (fuelErr: any) {
          warnings.push(`Fuel surcharge update warning: ${fuelErr?.message || 'Unknown error'}`);
        }

        const origin = req.headers.get('origin') || req.headers.get('referer') || 'https://prospect.mailplus.com.au';
        await sendCsFuelSurchargeItEmail({
          leadId,
          companyName: existingDocData.companyName || 'Customer',
          newFuelSurchargeRate: parsedFuelRate,
          effectiveDate: savedDateStr,
          requestType: 'cancellation',
          saveStrategy: strategy,
          confirmedByName: actor,
          confirmedByEmail: data.userEmail || '',
          notes: notesVal || undefined,
          baseUrl: origin.replace(/\/$/, ''),
        }).catch(() => {});
      }

      await syncCsOutcomeToAccountsEnquiry({
        leadId,
        csRequestDocId: csRequestDocs[0]?.id,
        cancellationDocId: cancellationDocs[0]?.id,
        outcome: 'saved',
        actor,
        notes: notesVal || `Reverted from Cancelled to Saved (${strategy})`,
        ...(parsedFuelRate !== undefined ? { finalSurchargeRate: parsedFuelRate } : {}),
      }).catch(() => {});

      return NextResponse.json({
        success: true,
        action: data.action,
        isFuture: false,
        newStatus: 'Saved',
        warnings,
      });
    }

    // ---------------- ACTION 3: SAVED -> CANCELLED ----------------
    const targetDate = normalizeYmd(data.cancellationDate) || todayStr;
    const isFuture = targetDate > todayStr;
    const themeName = data.cancellationTheme || '';
    const themeId = data.cancellationThemeId || '';
    const whyName = data.cancellationCategory || '';
    const whyId = data.cancellationWhyId || '';
    const reasonName = data.cancellationReason || 'Other';
    const reasonId = data.cancellationReasonId || '';
    const cancelType = data.cancellationType || 'Customer';
    const notesVal = data.notes || '';
    const hasAttachmentsPayload = Array.isArray(data.attachments);
    const attachmentsPayload = hasAttachmentsPayload ? data.attachments! : undefined;

    const reqUpdates: Record<string, any> = {
      status: 'Cancelled',
      trueServiceCancellationDate: targetDate,
      cancellationType: cancelType,
      cancelledByFranchisee: cancelType === 'Franchisee',
      isFranchiseeCancelled: cancelType === 'Franchisee',
      cancellationTheme: themeName,
      cancellationThemeId: themeId,
      cancellationWhy: whyName,
      cancellationWhyId: whyId,
      cancellationReason: reasonName,
      cancellationReasonId: reasonId,
      notes: notesVal,
      ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
      processedBy: actor,
      processedAt: nowIso,
      lastEditedBy: actor,
      lastEditedAt: nowIso,
    };

    await Promise.all([
      ...csRequestDocs.map((ref) => ref.update(reqUpdates).catch(() => {})),
      ...cancellationDocs.map((ref) => ref.update(reqUpdates).catch(() => {})),
    ]);

    const cancelUpdates: Record<string, any> = {
      ...(isFuture
        ? {
            scheduledCancellation: {
              cancellationDate: targetDate,
              netsuiteId: resolvedNsId,
              companyName: existingDocData.companyName || '',
              linkedSalesRep:
                existingDocData.salesRepAssigned ||
                existingDocData.accountManagerAssigned ||
                'Unassigned',
              cancellationType: cancelType,
              cancelledByFranchisee: cancelType === 'Franchisee',
              isFranchiseeCancelled: cancelType === 'Franchisee',
              cancellationTheme: themeName,
              cancellationThemeId: themeId,
              cancellationCategory: whyName,
              cancellationWhyId: whyId,
              cancellationReason: reasonName,
              cancellationReasonId: reasonId,
              notes: notesVal,
              ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
              processedBy: actor,
              processedAt: nowIso,
            },
          }
        : {
            customerStatus: 'Lost Customer',
            status: 'Lost Customer',
            netsuiteLeadStatus: 'Customer - Lost',
            scheduledCancellation: null,
          }),
      cancellationRequested: false,
      serviceChangeRequested: false,
      ...(hasAttachmentsPayload ? { attachments: attachmentsPayload } : {}),
      cancellationdate: targetDate,
      cancellationDate: targetDate,
      cancellationProcessedAt: nowIso,
      cancellationProcessedBy: actor,
      serviceCancelledOnDate: nowIso,
      serviceCancelledBy: actor,
      cancellationType: cancelType,
      cancelledByFranchisee: cancelType === 'Franchisee',
      isFranchiseeCancelled: cancelType === 'Franchisee',
      cancellationTheme: themeName,
      cancellationThemeId: themeId,
      cancellationCategory: whyName,
      cancellationWhyId: whyId,
      cancellationReason: reasonName,
      cancellationReasonId: reasonId,
      statusReason: reasonName,
      updatedAt: nowIso,
    };

    const actNote =
      `Outcome Changed (Saved → Cancelled) by ${actor}.\n` +
      `Stop Date: ${targetDate} (${isFuture ? 'Scheduled' : 'Effective immediately'}).\n` +
      `Reason: ${themeName ? `${themeName} > ` : ''}${whyName ? `${whyName} > ` : ''}${reasonName}` +
      (notesVal ? `\nNotes: ${notesVal}` : '') +
      (attachmentsPayload && attachmentsPayload.length > 0
        ? `\nAttachments (${attachmentsPayload.length}): ${attachmentsPayload.map((a) => a.name).join(', ')}`
        : '');

    await applyToCompanyAndLead(cancelUpdates, actNote, attachmentsPayload);

    if (!isFuture) {
      await runImmediateDeactivation(targetDate, {
        themeName,
        themeId,
        whyName,
        whyId,
        reasonName,
        reasonId,
        notes: notesVal,
      });
    }

    await syncCsOutcomeToAccountsEnquiry({
      leadId,
      csRequestDocId: csRequestDocs[0]?.id,
      cancellationDocId: cancellationDocs[0]?.id,
      outcome: 'cancelled',
      actor,
      notes: notesVal || `Outcome changed from Saved to Cancelled (Stop Date: ${targetDate})`,
    }).catch(() => {});

    return NextResponse.json({
      success: true,
      action: data.action,
      isFuture,
      newStatus: isFuture ? 'Scheduled' : 'Lost Customer',
      cancellationDate: targetDate,
      warnings,
    });
  } catch (error: any) {
    console.error('[API /api/cancellations/manage Error]:', error);
    return NextResponse.json(
      { success: false, error: error?.message || 'Internal Server Error' },
      { status: 500 }
    );
  }
}
