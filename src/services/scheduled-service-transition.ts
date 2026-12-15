import { adminDb } from '@/services/firebase-server';
import { syncPmpoToLocalMileServer } from '@/services/localmile-sync-server';
import { calculateMonthlyValue } from '@/lib/mrr';
import { deactivateMailPlusCustomerOnServer } from '@/services/mailplus-customer-deactivation-server';
import { processLpoCancellationCascade } from '@/services/lpo-cancellation-cascade-server';
import { sendFieldSalesOutcomeToNetSuite } from '@/services/netsuite-field-sales-proxy';

function getTodayDateSydney(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
}

function normalizeDateToYmd(dateVal: unknown): string | null {
  if (!dateVal) return null;
  const str = String(dateVal).trim();
  if (!str) return null;

  const dmyMatch = str.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (dmyMatch) {
    const day = dmyMatch[1].padStart(2, '0');
    const month = dmyMatch[2].padStart(2, '0');
    const year = dmyMatch[3];
    return `${year}-${month}-${day}`;
  }

  const ymdMatch = str.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    return `${ymdMatch[1]}-${ymdMatch[2]}-${ymdMatch[3]}`;
  }

  const parsed = new Date(str);
  if (!Number.isNaN(parsed.getTime())) {
    return parsed.toLocaleDateString('en-CA', { timeZone: 'Australia/Sydney' });
  }

  return null;
}

/**
 * Scans companies and leads collections for due scheduledCancellation entries
 * (cancellationDate <= today), marks the customer as Lost Customer,
 * calls the MailPlus deactivate_customer API, and runs LPO/LocalMile deactivation.
 */
export async function processScheduledCancellations(): Promise<{
  processedCount: number;
  results: Array<{ id: string; collection: string; success: boolean; message?: string }>;
}> {
  const results: Array<{ id: string; collection: string; success: boolean; message?: string }> = [];
  const todayStr = getTodayDateSydney();
  const nowStr = new Date().toISOString();
  const processedLeadIds = new Set<string>();

  const collections = ['companies', 'leads'] as const;

  for (const colName of collections) {
    try {
      const snap = await adminDb
        .collection(colName)
        .where('scheduledCancellation', '!=', null)
        .get();

      for (const docSnap of snap.docs) {
        if (processedLeadIds.has(docSnap.id)) {
          continue;
        }

        const data = docSnap.data() || {};
        const schedCancel = data.scheduledCancellation;

        if (!schedCancel || !schedCancel.cancellationDate) {
          continue;
        }

        const cancellationDateStr = normalizeDateToYmd(schedCancel.cancellationDate);

        // Process if cancellation date is today or earlier
        if (cancellationDateStr && cancellationDateStr <= todayStr) {
          processedLeadIds.add(docSnap.id);

          try {
            console.log(
              `[Scheduled Cancellation] Marking ${colName}/${docSnap.id} as Lost Customer (Cancellation Date: ${cancellationDateStr})...`
            );

            const updates: Record<string, any> = {
              customerStatus: 'Lost Customer',
              status: 'Lost Customer',
              cancellationRequested: false,
              serviceChangeRequested: false,
              scheduledCancellation: null,
              cancellationdate: cancellationDateStr,
              cancellationDate: cancellationDateStr,
              cancellationProcessedAt: schedCancel.processedAt || nowStr,
              cancellationProcessedBy: schedCancel.processedBy || 'System (Scheduled Cancellation)',
              serviceCancelledOnDate: nowStr,
              ...(schedCancel.cancellationReason ? { cancellationReason: schedCancel.cancellationReason } : {}),
              ...(schedCancel.cancellationReasonId !== undefined ? { cancellationReasonId: schedCancel.cancellationReasonId } : {}),
              ...(schedCancel.cancellationTheme !== undefined ? { cancellationTheme: schedCancel.cancellationTheme } : {}),
              ...(schedCancel.cancellationThemeId !== undefined ? { cancellationThemeId: schedCancel.cancellationThemeId } : {}),
              ...(schedCancel.cancellationCategory !== undefined ? { cancellationCategory: schedCancel.cancellationCategory } : {}),
              ...(schedCancel.cancellationWhyId !== undefined ? { cancellationWhyId: schedCancel.cancellationWhyId } : {}),
              ...(schedCancel.cancellationType ? { cancellationType: schedCancel.cancellationType } : {}),
              ...(schedCancel.cancelledByFranchisee !== undefined ? { cancelledByFranchisee: schedCancel.cancelledByFranchisee } : {}),
              ...(schedCancel.isFranchiseeCancelled !== undefined ? { isFranchiseeCancelled: schedCancel.isFranchiseeCancelled } : {}),
              updatedAt: nowStr,
            };

            const compRef = adminDb.collection('companies').doc(docSnap.id);
            const leadRef = adminDb.collection('leads').doc(docSnap.id);
            const [compDoc, leadDoc] = await Promise.all([
              compRef.get().catch(() => null),
              leadRef.get().catch(() => null),
            ]);

            if (compDoc && compDoc.exists) {
              await compRef.update(updates);
              await compRef.collection('activity').add({
                type: 'Update',
                date: nowStr,
                notes: `Scheduled customer cancellation took effect on ${cancellationDateStr}. Customer marked as Lost Customer and deactivated in MailPlus.`,
                author: 'System (Scheduled Cancellation)',
                createdAt: nowStr,
              }).catch(() => {});
            }

            if (leadDoc && leadDoc.exists) {
              await leadRef.update(updates);
              await leadRef.collection('activity').add({
                type: 'Update',
                date: nowStr,
                notes: `Scheduled customer cancellation took effect on ${cancellationDateStr}. Customer marked as Lost Customer and deactivated in MailPlus.`,
                author: 'System (Scheduled Cancellation)',
                createdAt: nowStr,
              }).catch(() => {});
            }

            const resolvedNsId = String(
              schedCancel.netsuiteId ||
                data.netsuiteId ||
                data.internalid ||
                data.internalId ||
                (/^\d+$/.test(docSnap.id) ? docSnap.id : '')
            ).trim();

            // Sync Customer - Lost outcome to NetSuite (Script 2514) when scheduled cancellation takes effect
            let nsSynced = false;
            try {
              const nsRes = await sendFieldSalesOutcomeToNetSuite({
                leadId: docSnap.id,
                outcome: 'Customer - Lost',
                linkedSalesRep:
                  schedCancel.linkedSalesRep ||
                  data.salesRepAssigned ||
                  data.accountManagerAssigned ||
                  'Unassigned',
                processedBy: schedCancel.processedBy || 'System (Scheduled Cancellation)',
                cancellationTheme: schedCancel.cancellationTheme || data.cancellationTheme || '',
                cancellationThemeId: schedCancel.cancellationThemeId || data.cancellationThemeId || '',
                cancellationWhy:
                  schedCancel.cancellationCategory ||
                  schedCancel.cancellationWhy ||
                  data.cancellationCategory ||
                  '',
                cancellationWhyId: schedCancel.cancellationWhyId || data.cancellationWhyId || '',
                cancellationReason: schedCancel.cancellationReason || data.cancellationReason || 'Other',
                cancellationReasonId: schedCancel.cancellationReasonId || data.cancellationReasonId || '',
                cancellationDate: cancellationDateStr,
                cancellationNotes: schedCancel.notes || data.cancellationNotes || '',
              });

              nsSynced = nsRes.success;
              if (nsRes.success) {
                const syncUpdates = {
                  netsuiteLeadStatus: 'Customer - Lost',
                  syncedWithNetSuite: true,
                  lastSyncedWithNetSuite: nowStr,
                };
                if (compDoc && compDoc.exists) {
                  await compRef.update(syncUpdates).catch(() => {});
                }
                if (leadDoc && leadDoc.exists) {
                  await leadRef.update(syncUpdates).catch(() => {});
                }
              }
            } catch (nsErr) {
              console.warn(`[Scheduled Cancellation] NetSuite outcome sync warning for ${docSnap.id}:`, nsErr);
            }

            const deactRes = await deactivateMailPlusCustomerOnServer({
              leadId: docSnap.id,
              nsId: resolvedNsId || undefined,
              triggeredBy: 'System (Scheduled Cancellation)',
              deactivateStaff: true,
            });

            await processLpoCancellationCascade({
              leadId: docSnap.id,
              nsId: resolvedNsId || undefined,
              companyName: data.companyName || schedCancel.companyName,
              cancellationReason: schedCancel.cancellationReason || data.cancellationReason || 'Customer Cancelled',
              cancelledBy: 'System (Scheduled Cancellation)',
            }).catch((err) => {
              console.warn(`[Scheduled Cancellation] LPO cascade warning for ${docSnap.id}:`, err);
            });

            results.push({
              id: docSnap.id,
              collection: colName,
              success: true,
              message: `Marked as Lost Customer on cancellation date ${cancellationDateStr}. NetSuite sync: ${
                nsSynced ? 'Success' : 'Failed'
              }. MailPlus deactivation: ${
                deactRes.success ? 'Success' : deactRes.message
              }`,
            });
          } catch (itemErr: any) {
            console.error(`[Scheduled Cancellation Error] Failed for ${colName}/${docSnap.id}:`, itemErr);
            results.push({
              id: docSnap.id,
              collection: colName,
              success: false,
              message: itemErr.message || String(itemErr),
            });
          }
        }
      }
    } catch (colErr: any) {
      console.error(`[Scheduled Cancellation Query Error] Failed searching ${colName}:`, colErr);
    }
  }

  return {
    processedCount: results.filter((r) => r.success).length,
    results,
  };
}

/**
 * Scans companies and leads collections for due scheduledServiceChange entries
 * (effectiveDate <= today), promotes them into active services, syncs PMPO to LocalMile,
 * and also processes due scheduled customer cancellations.
 */
export async function processScheduledServiceChanges(): Promise<{
  processedCount: number;
  results: Array<{ id: string; collection: string; success: boolean; message?: string }>;
  cancellationsProcessedCount?: number;
  cancellationResults?: Array<{ id: string; collection: string; success: boolean; message?: string }>;
}> {
  const results: Array<{ id: string; collection: string; success: boolean; message?: string }> = [];
  const todayStr = getTodayDateSydney();
  const nowStr = new Date().toISOString();

  const collections = ['companies', 'leads'] as const;

  for (const colName of collections) {
    try {
      const snap = await adminDb.collection(colName).where('scheduledServiceChange', '!=', null).get();
      
      for (const docSnap of snap.docs) {
        const data = docSnap.data();
        const sched = data.scheduledServiceChange;
        
        if (!sched || !sched.effectiveDate || !sched.services) {
          continue;
        }

        const effectiveDateStr = normalizeDateToYmd(sched.effectiveDate);
        
        // Process if effective date is today or earlier
        if (effectiveDateStr && effectiveDateStr <= todayStr) {
          try {
            console.log(`[Scheduled Transition] Promoting service change for ${colName}/${docSnap.id} (Effective: ${effectiveDateStr})...`);
            
            // Archive current live services before promoting new services
            const currentServices = data.services || [];
            const currentHistory = data.serviceHistory || [];
            const newMrr = typeof sched.monthlyValue === 'number' && sched.monthlyValue > 0
              ? sched.monthlyValue
              : calculateMonthlyValue({ services: sched.services, customerStatus: 'Won' }, true);

            const updates: any = {
              services: sched.services,
              monthlyValue: newMrr,
              mrr: newMrr,
              estimatedMrr: newMrr,
              lastServiceChangeDate: nowStr,
              scheduledServiceChange: null,
              updatedAt: nowStr
            };

            if (currentServices.length > 0) {
              const historyRecord = {
                services: currentServices,
                products: data.products || [],
                replacedAt: nowStr,
                replacedBy: 'System (Scheduled Transition)',
                scfId: sched.scfId || null,
                effectiveDate: effectiveDateStr
              };
              updates.serviceHistory = [historyRecord, ...currentHistory];
            }

            if (sched.products && Array.isArray(sched.products) && sched.products.length > 0) {
              updates.products = sched.products;
            }

            await docSnap.ref.update(updates);

            // Sync PMPO service to LocalMile scheduled_jobs with effective date
            const syncRes = await syncPmpoToLocalMileServer(docSnap.id, data, sched.services, effectiveDateStr);

            // Log activity audit doc
            try {
              await docSnap.ref.collection('activity').add({
                type: 'Update',
                notes: `Promoted scheduled service change effective from ${effectiveDateStr}. Live service rates & frequencies updated.`,
                author: 'System (Scheduled Transition)',
                createdAt: nowStr
              });
            } catch (actErr) {
              /* ignore activity log failure */
            }

            results.push({
              id: docSnap.id,
              collection: colName,
              success: true,
              message: `Promoted services effective from ${effectiveDateStr}. LocalMile sync: ${syncRes.success ? 'Success' : syncRes.message || 'Failed'}`
            });
          } catch (itemErr: any) {
            console.error(`[Scheduled Transition Error] Failed for ${colName}/${docSnap.id}:`, itemErr);
            results.push({
              id: docSnap.id,
              collection: colName,
              success: false,
              message: itemErr.message || String(itemErr)
            });
          }
        }
      }
    } catch (colErr: any) {
      console.error(`[Scheduled Transition Query Error] Failed searching ${colName}:`, colErr);
    }
  }

  const cancellationRes = await processScheduledCancellations();

  return {
    processedCount: results.filter(r => r.success).length + cancellationRes.processedCount,
    results,
    cancellationsProcessedCount: cancellationRes.processedCount,
    cancellationResults: cancellationRes.results,
  };
}
