import { adminDb } from '@/services/firebase-server';
import { disableLpoPlusAccount } from '@/services/lpo-plus-service';
import { deactivateMailPlusCustomerOnServer } from '@/services/mailplus-customer-deactivation-server';

export interface LpoCancellationCascadeOptions {
  leadId: string;
  nsId?: string;
  companyName?: string;
  cancellationReason?: string;
  cancellationReasonId?: string;
  cancellationTheme?: string;
  cancellationThemeId?: string;
  cancellationCategory?: string;
  cancellationWhyId?: string;
  cancellationDate?: string;
  notes?: string;
  cancelledBy?: string;
  selectedChildIds?: string[];
}

/**
 * Handles cascading cancellation for LPO Network customers:
 * 1. Cancels all child leads and companies linked to the parent.
 * 2. Marks linked lpo_leads documents as 'Lost' / 'Disabled'.
 * 3. Disables LPO.Plus application user access (Auth & lpoconnect DB).
 */
export async function processLpoCancellationCascade(options: LpoCancellationCascadeOptions): Promise<{ success: boolean; updatedChildCount: number; updatedLpoCount: number }> {
  const { leadId, cancellationReason = 'Customer Cancelled', cancelledBy = 'System' } = options;
  const nowIso = new Date().toISOString();

  try {
    // 1. Fetch lead and company data
    const leadRef = adminDb.collection('leads').doc(leadId);
    const compRef = adminDb.collection('companies').doc(leadId);
    const [leadSnap, compSnap] = await Promise.all([leadRef.get(), compRef.get()]);

    const data = { ...(compSnap.exists ? compSnap.data() : {}), ...(leadSnap.exists ? leadSnap.data() : {}) };
    const companyName = options.companyName || data.companyName || 'Company';

    const isLpoContext = 
      data.bucket === 'lpo_network' || 
      data.isLpoLead || 
      Boolean(data.lpoLeadId) || 
      Boolean(data.linkedLpoLeadId) || 
      Boolean(data.createdParentLeadId) || 
      Boolean(data.isParentLead) ||
      Boolean(data.parentLeadId);

    const childLeadIds = new Set<string>();
    const childCompIds = new Set<string>();
    const lpoLeadIdsToUpdate = new Set<string>();

    if (data.lpoLeadId) lpoLeadIdsToUpdate.add(data.lpoLeadId);
    if (data.linkedLpoLeadId) lpoLeadIdsToUpdate.add(data.linkedLpoLeadId);
    if (data.createdParentLeadId) lpoLeadIdsToUpdate.add(data.createdParentLeadId);

    // Query child leads and companies
    const parentIdToSearch = data.parentLeadId || leadId;
    const [qChildLeads, qChildComps] = await Promise.all([
      adminDb.collection('leads').where('parentLeadId', '==', parentIdToSearch).get(),
      adminDb.collection('companies').where('parentLeadId', '==', parentIdToSearch).get()
    ]);

    qChildLeads.docs.forEach(d => { if (d.id !== leadId) childLeadIds.add(d.id); });
    qChildComps.docs.forEach(d => { if (d.id !== leadId) childCompIds.add(d.id); });

    // Also search for child leads where parentLeadId == leadId
    if (parentIdToSearch !== leadId) {
      const [qChildLeads2, qChildComps2] = await Promise.all([
        adminDb.collection('leads').where('parentLeadId', '==', leadId).get(),
        adminDb.collection('companies').where('parentLeadId', '==', leadId).get()
      ]);
      qChildLeads2.docs.forEach(d => { if (d.id !== leadId) childLeadIds.add(d.id); });
      qChildComps2.docs.forEach(d => { if (d.id !== leadId) childCompIds.add(d.id); });
    }

    // Find linked lpo_leads docs
    const [qLpo1, qLpo2, qLpo3] = await Promise.all([
      adminDb.collection('lpo_leads').where('createdParentLeadId', '==', parentIdToSearch).get(),
      adminDb.collection('lpo_leads').where('linkedLeadId', '==', leadId).get(),
      adminDb.collection('lpo_leads').where('createdChildLeadIds', 'array-contains', leadId).get()
    ]);

    qLpo1.docs.forEach(d => lpoLeadIdsToUpdate.add(d.id));
    qLpo2.docs.forEach(d => lpoLeadIdsToUpdate.add(d.id));
    qLpo3.docs.forEach(d => lpoLeadIdsToUpdate.add(d.id));

    let childCount = 0;
    // Note: Per policy rules, when a parent or child company is marked lost, child leads and child companies are NOT automatically marked lost unless explicitly selected by the user (e.g. LPO Network parent cancellation).
    const requestedChildIds = Array.isArray(options.selectedChildIds)
      ? Array.from(new Set(options.selectedChildIds.map((id) => String(id).trim()).filter((id) => id && id !== leadId)))
      : [];

    if (isLpoContext && requestedChildIds.length > 0) {
      const allowedChildIds = new Set([...childLeadIds, ...childCompIds]);
      for (const childId of requestedChildIds) {
        if (!allowedChildIds.has(childId)) continue;
        try {
          const cLeadRef = adminDb.collection('leads').doc(childId);
          const cCompRef = adminDb.collection('companies').doc(childId);
          const [cLeadSnap, cCompSnap] = await Promise.all([cLeadRef.get(), cCompRef.get()]);

          if (!cLeadSnap.exists && !cCompSnap.exists) continue;

          const cData = { ...(cCompSnap.exists ? cCompSnap.data() : {}), ...(cLeadSnap.exists ? cLeadSnap.data() : {}) };
          const isChildCompanyOrSigned = Boolean(
            cCompSnap.exists ||
            ['signed', 'signed customer', 'won', 'customer'].includes(String(cData.status || '').toLowerCase().trim()) ||
            ['signed', 'signed customer', 'won', 'customer'].includes(String(cData.customerStatus || '').toLowerCase().trim())
          );
          const targetStatus = isChildCompanyOrSigned ? 'Lost Customer' : 'Lost';
          const targetNsStatus = isChildCompanyOrSigned ? 'Customer - Lost' : 'Lead - Lost';
          const childReason = cancellationReason || 'Parent LPO Cancelled';
          const childUpdate: Record<string, any> = {
            status: targetStatus,
            customerStatus: targetStatus,
            netsuiteLeadStatus: targetNsStatus,
            statusReason: childReason,
            cancellationRequested: false,
            scheduledCancellation: null,
            cancellationReason: childReason,
            ...(options.cancellationReasonId ? { cancellationReasonId: options.cancellationReasonId } : {}),
            ...(options.cancellationTheme ? { cancellationTheme: options.cancellationTheme } : {}),
            ...(options.cancellationThemeId ? { cancellationThemeId: options.cancellationThemeId } : {}),
            ...(options.cancellationCategory ? { cancellationCategory: options.cancellationCategory } : {}),
            ...(options.cancellationWhyId ? { cancellationWhyId: options.cancellationWhyId } : {}),
            cancellationdate: options.cancellationDate || nowIso.substring(0, 10),
            cancellationDate: options.cancellationDate || nowIso.substring(0, 10),
            ...(options.notes ? { cancellationNotes: options.notes } : {}),
            cancellationProcessedAt: nowIso,
            cancellationProcessedBy: cancelledBy,
            serviceCancelledOnDate: nowIso,
            serviceCancelledBy: cancelledBy,
            updatedAt: nowIso,
          };

          const activityEntry = {
            type: 'StatusChange',
            notes: `Marked as ${targetStatus} via parent LPO Network cancellation ("${companyName}", ID: ${leadId}) by ${cancelledBy}. Reason: ${childReason}.`,
            author: cancelledBy,
            date: nowIso,
          };

          if (cCompSnap.exists) {
            await cCompRef.update(childUpdate);
            await cCompRef.collection('activity').add(activityEntry);
          }
          if (cLeadSnap.exists) {
            await cLeadRef.update(childUpdate);
            await cLeadRef.collection('activity').add(activityEntry);
          }

          const childNsId =
            cData.netsuiteId ||
            cData.internalid ||
            cData.internalId ||
            (/^\d+$/.test(childId) ? childId : undefined);
          if (childNsId) {
            await deactivateMailPlusCustomerOnServer({
              leadId: childId,
              nsId: String(childNsId),
              triggeredBy: cancelledBy,
            }).catch((err) => console.warn(`[processLpoCancellationCascade] Child ${childId} MailPlus deactivation warning:`, err));
          }

          try {
            const { deactivateLocalMileScheduledJobs } = await import('@/services/localmile-scheduled-jobs-service');
            await deactivateLocalMileScheduledJobs(childId, {
              reason: `LPO Parent Cancellation Cascade: ${childReason}`,
              deactivatedBy: cancelledBy,
            });
          } catch (schedErr) {
            console.warn(`[processLpoCancellationCascade] Child ${childId} scheduled jobs deactivation warning:`, schedErr);
          }

          childCount++;
        } catch (childErr) {
          console.warn(`[processLpoCancellationCascade] Failed to cancel selected child ${childId}:`, childErr);
        }
      }
    }


    let lpoCount = 0;

    // Update lpo_leads documents and disable LPO.Plus accounts
    for (const lpoId of Array.from(lpoLeadIdsToUpdate)) {
      lpoCount++;
      const lpoRef = adminDb.collection('lpo_leads').doc(lpoId);
      const lpoSnap = await lpoRef.get();
      if (lpoSnap.exists) {
        const lpoData = lpoSnap.data() || {};
        await lpoRef.update({
          status: 'Lost',
          lpoPlusStatus: 'Disabled',
          lossReason: `Customer Cancelled: ${cancellationReason}`,
          updatedAt: nowIso
        });
        await lpoRef.collection('activity').add({
          type: 'StatusChange',
          notes: `LPO lead status updated to Lost (Linked customer "${companyName}" was cancelled).`,
          author: cancelledBy,
          createdAt: nowIso
        });

        const netSuiteId = lpoData.netsuiteId || lpoData.lpoId || lpoData.createdParentLeadId || lpoId;
        const contactEmail = lpoData.contactEmail || lpoData.email || lpoData.customerEmail || data.customerServiceEmail || '';
        await disableLpoPlusAccount(netSuiteId, contactEmail);
      }
    }

    // Disable LPO.Plus account directly for main customer if LPO context
    if (isLpoContext) {
      const mainNetsuiteId = data.netsuiteId || data.lpoId || data.lpoLeadId || leadId;
      const mainEmail = data.customerServiceEmail || data.email || data.contactEmail || '';
      await disableLpoPlusAccount(mainNetsuiteId, mainEmail);
    }

    // Deactivate customer in MailPlus (PUT /api/v1/general/customers/deactivate_customer?ns_id=)
    try {
      const targetNsId =
        options.nsId ||
        data.netsuiteId ||
        data.internalid ||
        data.internalId ||
        (/^\d+$/.test(String(leadId).trim()) ? String(leadId).trim() : undefined);
      await deactivateMailPlusCustomerOnServer({
        leadId,
        nsId: targetNsId,
        triggeredBy: cancelledBy,
      });
    } catch (mpErr) {
      console.warn('[processLpoCancellationCascade] MailPlus customer deactivation warning:', mpErr);
    }

    // Inactivate any scheduled jobs in LocalMile Plus
    try {
      const { deactivateLocalMileScheduledJobs } = await import('@/services/localmile-scheduled-jobs-service');
      await deactivateLocalMileScheduledJobs(leadId, {
        reason: `LPO Cancellation Cascade: ${cancellationReason}`,
        deactivatedBy: cancelledBy
      });
    } catch (schedErr) {
      console.warn('[processLpoCancellationCascade] Scheduled jobs deactivation warning:', schedErr);
    }

    return { success: true, updatedChildCount: childCount, updatedLpoCount: lpoCount };
  } catch (error) {
    console.error('[processLpoCancellationCascade] Error processing cascade:', error);
    return { success: false, updatedChildCount: 0, updatedLpoCount: 0 };
  }
}
