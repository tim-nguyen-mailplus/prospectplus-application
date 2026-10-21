import { getLocalMilePlusDb, getLocalMileAdminAuth } from '@/lib/localmile-db';
import { adminApp } from '@/lib/firebase-admin';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { syncPmpoToLocalMileServer } from '@/services/localmile-sync-server';
import { resendLocalMileEmail, initiateLocalMileTrial } from '@/services/netsuite-localmile-proxy';

export interface LocalMileUserSummary {
  id: string;
  email: string;
  name: string;
  status: string;
  role?: string;
  disabled?: boolean;
}

export interface LocalMileCompanyStatusResponse {
  success: boolean;
  exists: boolean;
  companyId: string;
  companyName?: string;
  companyStatus: 'active' | 'cancelled' | 'no_status' | 'not_found' | string;
  isCompanyActive: boolean;
  isCompanyCancelled: boolean;
  deactivatedAt?: string | null;
  reactivatedAt?: string | null;
  users: LocalMileUserSummary[];
  totalUsers: number;
  activeUsersCount: number;
  pendingUsersCount: number;
  hasActiveUser: boolean;
  canReactivate: boolean;
  message?: string;
}

/**
 * Checks the LocalMile Plus Firestore database for the company and associated users.
 */
export async function getLocalMileCompanyStatus(
  companyId: string
): Promise<LocalMileCompanyStatusResponse> {
  if (!companyId) {
    return {
      success: false,
      exists: false,
      companyId: '',
      companyStatus: 'not_found',
      isCompanyActive: false,
      isCompanyCancelled: false,
      users: [],
      totalUsers: 0,
      activeUsersCount: 0,
      pendingUsersCount: 0,
      hasActiveUser: false,
      canReactivate: false,
      message: 'Company ID is required.',
    };
  }

  try {
    const db = getLocalMilePlusDb();

    // 1. Fetch Company document from localmile-plus
    const companyDoc = await db.collection('companies').doc(String(companyId)).get();

    if (!companyDoc.exists) {
      return {
        success: true,
        exists: false,
        companyId,
        companyStatus: 'not_found',
        isCompanyActive: false,
        isCompanyCancelled: false,
        users: [],
        totalUsers: 0,
        activeUsersCount: 0,
        pendingUsersCount: 0,
        hasActiveUser: false,
        canReactivate: false,
        message: `Company ${companyId} does not exist in LocalMile database.`,
      };
    }

    const companyData = companyDoc.data() || {};
    const rawStatus = (companyData.status || '').toLowerCase().trim();
    const isCompanyCancelled = rawStatus === 'cancelled' || companyData.cancelled === true;
    const isCompanyActive = rawStatus === 'active' || (!isCompanyCancelled && !rawStatus);
    const resolvedStatus = isCompanyCancelled ? 'cancelled' : isCompanyActive ? 'active' : (rawStatus || 'no_status');

    // 2. Fetch associated users from localmile-plus
    const usersMap = new Map<string, LocalMileUserSummary>();

    const [byCompanyId, byCustomerId] = await Promise.all([
      db.collection('users').where('companyId', '==', String(companyId)).get().catch(() => null),
      db.collection('users').where('customer_id', '==', String(companyId)).get().catch(() => null),
    ]);

    const userDocs = [
      ...(byCompanyId?.docs || []),
      ...(byCustomerId?.docs || []),
    ];

    for (const doc of userDocs) {
      if (!usersMap.has(doc.id)) {
        const u = doc.data() || {};
        const firstName = u.first_name || '';
        const lastName = u.last_name === 'undefined' ? '' : (u.last_name || '');
        const fullName = `${firstName} ${lastName}`.trim() || u.name || 'User';
        const userStatus = u.status || (u.disabled ? 'Disabled' : 'Unknown');

        usersMap.set(doc.id, {
          id: doc.id,
          email: u.email || '',
          name: fullName,
          status: userStatus,
          role: u.role || 'customer',
          disabled: Boolean(u.disabled),
        });
      }
    }

    const users = Array.from(usersMap.values());
    const activeUsers = users.filter(
      (u) => (u.status === 'Active' || u.status === 'active') && !u.disabled
    );
    const pendingUsers = users.filter(
      (u) => u.status === 'Pending_Activation' && !u.disabled
    );

    const hasActiveUser = activeUsers.length > 0;
    // Can reactivate whenever company is cancelled or inactive in LocalMile Plus
    const canReactivate = isCompanyCancelled || (!isCompanyActive && companyDoc.exists);

    return {
      success: true,
      exists: true,
      companyId,
      companyName: companyData.companyName || companyData.name || '',
      companyStatus: resolvedStatus,
      isCompanyActive,
      isCompanyCancelled,
      deactivatedAt: companyData.deactivatedAt || null,
      reactivatedAt: companyData.reactivatedAt || null,
      users,
      totalUsers: users.length,
      activeUsersCount: activeUsers.length,
      pendingUsersCount: pendingUsers.length,
      hasActiveUser,
      canReactivate,
    };
  } catch (error: any) {
    console.error(`[LocalMile Company Status Error] Failed to get status for company ${companyId}:`, error);
    return {
      success: false,
      exists: false,
      companyId,
      companyStatus: 'error',
      isCompanyActive: false,
      isCompanyCancelled: false,
      users: [],
      totalUsers: 0,
      activeUsersCount: 0,
      pendingUsersCount: 0,
      hasActiveUser: false,
      canReactivate: false,
      message: error?.message || 'Failed to query LocalMile database.',
    };
  }
}

export interface LocalMileReactivateContactItem {
  id?: string;
  email: string;
  name?: string;
  phone?: string;
}

export interface ReactivateLocalMileCompanyOptions {
  companyId: string;
  reactivatedBy?: string;
  contactId?: string;
  contactEmail?: string;
  contacts?: LocalMileReactivateContactItem[];
  reactivateScheduledJobs?: boolean;
}

/**
 * Helper to determine what the lead/company status was before it was changed to 'Lost'.
 * Checks:
 * 1. statusHistory array on the document for previous non-lost status
 * 2. The document's 'status' field (if customerStatus was changed to Lost but status was preserved, e.g. 'Trialing LocalMile')
 * 3. Recent activity notes before the 'Lost' event
 * 4. LocalMile contextual fallback (e.g. 'Trialing LocalMile' if jobs exist, 'LocalMile Pending' if credentials exist)
 */
export function resolvePreLossStatus(docData: any, recentActivities?: any[]): string {
  const isLost = (s?: string | null): boolean => {
    if (!s || typeof s !== 'string') return false;
    const lower = s.trim().toLowerCase();
    return (
      lower === 'lost' ||
      lower === 'lost customer' ||
      lower === 'customer lost' ||
      lower === 'lor' ||
      lower.includes('lost') ||
      lower.includes('lor') ||
      lower === 'unqualified' ||
      lower === 'email brush off' ||
      lower === 'out of territory' ||
      lower.includes('cancelled') ||
      lower.includes('cancellation')
    );
  };

  // 1. Check statusHistory array on document if available
  if (Array.isArray(docData?.statusHistory) && docData.statusHistory.length > 0) {
    const sorted = [...docData.statusHistory].sort((a, b) => {
      const bTime = new Date(b.date || 0).getTime();
      const aTime = new Date(a.date || 0).getTime();
      return bTime - aTime;
    });

    const lostIndex = sorted.findIndex((h) => isLost(h.newStatus));
    if (lostIndex !== -1) {
      if (sorted[lostIndex].oldStatus && !isLost(sorted[lostIndex].oldStatus)) {
        return sorted[lostIndex].oldStatus.trim();
      }
      for (let i = lostIndex + 1; i < sorted.length; i++) {
        if (sorted[i].newStatus && !isLost(sorted[i].newStatus)) {
          return sorted[i].newStatus.trim();
        }
      }
    }
  }

  // 2. Check docData.status (often docData.customerStatus was set to Lost, while docData.status preserved the pipeline state)
  if (docData?.status && typeof docData.status === 'string' && !isLost(docData.status)) {
    return docData.status.trim();
  }

  // 3. Inspect recent activity logs
  if (Array.isArray(recentActivities) && recentActivities.length > 0) {
    const sortedActs = [...recentActivities].sort((a, b) => {
      const bTime = new Date(b.date || b.createdAt || 0).getTime();
      const aTime = new Date(a.date || a.createdAt || 0).getTime();
      return bTime - aTime;
    });

    let foundLostEvent = false;
    for (const act of sortedActs) {
      const note = String(act.notes || act.description || '');
      if (!foundLostEvent) {
        if (isLost(note) || /Status (?:changed|transitioned) to Lost/i.test(note)) {
          foundLostEvent = true;
          continue;
        }
      } else {
        const match = note.match(/Status (?:changed|transitioned) to ([^.\n(]+)/i);
        if (match && match[1]) {
          const candidate = match[1].trim();
          if (!isLost(candidate)) {
            return candidate;
          }
        }
      }
    }

    // Fallback search through all activities if foundLostEvent was not triggered
    for (const act of sortedActs) {
      const note = String(act.notes || act.description || '');
      const match = note.match(/Status (?:changed|transitioned) to ([^.\n(]+)/i);
      if (match && match[1]) {
        const candidate = match[1].trim();
        if (!isLost(candidate)) {
          return candidate;
        }
      }
    }
  }

  // 4. LocalMile contextual fallback
  if (docData?.hasCreatedJob || (docData?.jobCount && docData.jobCount > 0)) {
    return 'Trialing LocalMile';
  }
  if (docData?.localMileTermsAccepted || docData?.dateLocalmileAccepted) {
    return 'LocalMile Pending';
  }
  if (docData?.localMileRegistrationLink || docData?.serviceType) {
    return 'LocalMile Opportunity';
  }

  return 'In Progress';
}

/**
 * Reactivates a cancelled company in the LocalMile Plus database,
 * re-enables users, restores scheduled jobs (if selected),
 * restores status from 'Lost' back to previous status if applicable,
 * and logs an activity record in ProspectPlus.
 */
export async function reactivateLocalMileCompany(
  options: ReactivateLocalMileCompanyOptions
): Promise<{ success: boolean; message: string; data?: any }> {
  const {
    companyId,
    reactivatedBy = 'ProspectPlus Staff',
    contactEmail,
    contactId,
    contacts,
    reactivateScheduledJobs = true,
  } = options;

  if (!companyId) {
    return { success: false, message: 'companyId is required.' };
  }

  try {
    const db = getLocalMilePlusDb();
    const adminDb = getFirestore(adminApp);
    const nowIso = new Date().toISOString();

    // 1. Verify and update Company document in localmile-plus
    const companyRef = db.collection('companies').doc(String(companyId));
    const companySnap = await companyRef.get();

    if (!companySnap.exists) {
      return { success: false, message: `Company ${companyId} does not exist in LocalMile database.` };
    }

    await companyRef.update({
      status: 'active',
      reactivatedAt: nowIso,
      reactivatedBy,
      cancelled: false,
      updatedAt: nowIso,
    });

    console.log(`[LocalMile Reactivation] Successfully set company ${companyId} status to 'active' in localmile-plus.`);

    // 2. Re-enable existing users in localmile-plus (both Firestore and Firebase Auth)
    const [byCompanyId, byCustomerId] = await Promise.all([
      db.collection('users').where('companyId', '==', String(companyId)).get().catch(() => null),
      db.collection('users').where('customer_id', '==', String(companyId)).get().catch(() => null),
    ]);

    const userDocs = [
      ...(byCompanyId?.docs || []),
      ...(byCustomerId?.docs || []),
    ];

    const updatedUserEmails: string[] = [];
    const seenUserIds = new Set<string>();

    let localMileAuth: any = null;
    try {
      localMileAuth = getLocalMileAdminAuth();
    } catch (authInitErr) {
      console.warn('[LocalMile Reactivation] Could not initialize LocalMile Admin Auth:', authInitErr);
    }

    for (const doc of userDocs) {
      if (!seenUserIds.has(doc.id)) {
        seenUserIds.add(doc.id);
        const u = doc.data() || {};
        const updates: any = {};

        if (u.disabled) {
          updates.disabled = false;
        }
        if (u.status === 'cancelled' || u.status === 'disabled') {
          updates.status = 'Pending_Activation';
        }
        updates.updatedAt = nowIso;

        await doc.ref.update(updates);
        if (u.email) updatedUserEmails.push(u.email);

        // Also re-enable in Firebase Auth (localmile-plus)
        if (localMileAuth) {
          try {
            await localMileAuth.updateUser(doc.id, { disabled: false });
            console.log(`[LocalMile Reactivation] Successfully re-enabled Firebase Auth user ${doc.id} (${u.email || 'no email'})`);
          } catch (authErr: any) {
            if (u.email) {
              try {
                const userRecord = await localMileAuth.getUserByEmail(u.email);
                if (userRecord?.uid) {
                  await localMileAuth.updateUser(userRecord.uid, { disabled: false });
                  console.log(`[LocalMile Reactivation] Successfully re-enabled Firebase Auth user ${userRecord.uid} by email (${u.email})`);
                }
              } catch (emailErr) {
                console.warn(`[LocalMile Reactivation] Could not find Auth user by email ${u.email}:`, emailErr);
              }
            } else {
              console.warn(`[LocalMile Reactivation] Could not re-enable Auth user ${doc.id}:`, authErr?.message || authErr);
            }
          }
        }
      }
    }

    // 3. Reactivate scheduled jobs in localmile-plus if requested AND company has recurring PMPO
    let scheduledJobsReactivatedCount = 0;
    if (reactivateScheduledJobs) {
      let hasRecurringPmpo = false;
      try {
        const compDocSnap = await adminDb.collection('companies').doc(companyId).get();
        const lData = compDocSnap.exists ? compDocSnap.data() : (await adminDb.collection('leads').doc(companyId).get()).data();
        const services = lData?.services || [];
        const pmpo = services.find((s: any) => {
          const sName = String(s.name || s.service || '').toLowerCase();
          return sName.includes('pmpo') || sName.includes('outgoing mail lodgement');
        });
        const freq = pmpo?.frequency;
        hasRecurringPmpo = Boolean(
          pmpo && (
            (Array.isArray(freq) && freq.length > 0) ||
            (typeof freq === 'string' && freq.trim().toLowerCase() !== 'adhoc' && freq.trim().length > 0)
          ) &&
          (!pmpo.serviceType || String(pmpo.serviceType).toLowerCase() !== 'adhoc')
        );
      } catch (checkErr) {
        console.warn(`[LocalMile Reactivation] Could not check service recurrence:`, checkErr);
      }

      if (hasRecurringPmpo) {
        const scheduledJobsCol = db.collection('scheduled_jobs');
        const jobFields = ['company_id', 'companyId', 'customer_id', 'customerId'];
        const seenJobIds = new Set<string>();

        const jobUpdate = {
          status: 'active',
          isActive: true,
          is_active: true,
          cancelled: false,
          reactivatedAt: nowIso,
          reactivatedBy,
          updatedAt: nowIso,
        };

        // Direct doc
        try {
          const directJob = await scheduledJobsCol.doc(String(companyId)).get();
          if (directJob.exists) {
            await directJob.ref.update(jobUpdate);
            seenJobIds.add(directJob.id);
            scheduledJobsReactivatedCount++;
          }
        } catch (e) {}

        // Queries by company field
        await Promise.all(
          jobFields.map(async (field) => {
            try {
              const snap = await scheduledJobsCol.where(field, '==', String(companyId)).get();
              for (const docSnap of snap.docs) {
                if (!seenJobIds.has(docSnap.id)) {
                  await docSnap.ref.update(jobUpdate);
                  seenJobIds.add(docSnap.id);
                  scheduledJobsReactivatedCount++;
                }
              }
            } catch (queryErr) {}
          })
        );

        // Subcollection: companies/{companyId}/scheduled_jobs
        try {
          const subSnap = await db.collection('companies').doc(String(companyId)).collection('scheduled_jobs').get();
          for (const docSnap of subSnap.docs) {
            await docSnap.ref.update(jobUpdate);
            scheduledJobsReactivatedCount++;
          }
        } catch (subErr) {}

        // If ProspectPlus lead has PMPO recurring service, resync
        try {
          const compDocSnap = await adminDb.collection('companies').doc(companyId).get();
          const lData = compDocSnap.exists ? compDocSnap.data() : (await adminDb.collection('leads').doc(companyId).get()).data();
          if (lData && Array.isArray(lData.services)) {
            await syncPmpoToLocalMileServer(String(companyId), lData, lData.services);
          }
        } catch (syncErr) {
          console.warn(`[LocalMile Reactivation] PMPO resync warning:`, syncErr);
        }
      } else {
        console.log(`[LocalMile Reactivation] Company ${companyId} has Adhoc or no recurring PMPO service. Skipping scheduled jobs reactivation.`);
      }
    }

    // 4. Handle Contact Activation / Auth Link in ProspectPlus (supports multiple contacts)
    const targetContacts: LocalMileReactivateContactItem[] = [];
    if (Array.isArray(contacts) && contacts.length > 0) {
      targetContacts.push(...contacts.filter(c => c.email && typeof c.email === 'string' && c.email.includes('@')));
    } else if (contactEmail) {
      targetContacts.push({ id: contactId, email: contactEmail });
    }

    const provisionedEmails: string[] = [];
    const resentEmails: string[] = [];

    for (const target of targetContacts) {
      try {
        let contactData: any = null;
        if (target.id) {
          const compContactSnap = await adminDb.collection('companies').doc(companyId).collection('contacts').doc(target.id).get();
          if (compContactSnap.exists) {
            contactData = compContactSnap.data();
          } else {
            const leadContactSnap = await adminDb.collection('leads').doc(companyId).collection('contacts').doc(target.id).get();
            if (leadContactSnap.exists) contactData = leadContactSnap.data();
          }
        }

        // Ensure contact's Firebase Auth user is enabled in localmile-plus if already existing
        if (localMileAuth && target.email) {
          try {
            const authRecord = await localMileAuth.getUserByEmail(target.email);
            if (authRecord && authRecord.disabled) {
              await localMileAuth.updateUser(authRecord.uid, { disabled: false });
              console.log(`[LocalMile Reactivation] Re-enabled disabled Auth account for contact ${target.email} (${authRecord.uid})`);
            }
          } catch (e) {
            // User does not exist in Auth yet, which is expected
          }
        }

        if (contactData?.securityCode && contactData?.localMilePlusAuthLink) {
          const resendRes = await resendLocalMileEmail({
            leadId: String(companyId),
            contactEmail: target.email,
            contactFirstName: contactData.name || contactData.firstName || target.name || 'Valued Customer',
            securityCode: contactData.securityCode,
            localMilePlusAuthLink: contactData.localMilePlusAuthLink,
            userEmail: 'localmile@mailplus.com.au',
            userName: reactivatedBy,
          });
          if (resendRes.success) {
            resentEmails.push(target.email);
          }
        } else {
          // Provision new access for this contact via NetSuite proxy
          const initRes = await initiateLocalMileTrial({
            leadId: String(companyId),
            contactFirstName: contactData?.name || contactData?.firstName || target.name || 'Valued Customer',
            contactEmail: target.email,
            contactPhone: contactData?.phone || target.phone,
            userEmail: 'localmile@mailplus.com.au',
            userName: reactivatedBy,
          });

          if (initRes.success && initRes.localMilePlusAuthLink && initRes.securityCode) {
            provisionedEmails.push(target.email);
            const contactUpdates = {
              accessToLocalMile: 'yes',
              localMilePlusAuthLink: initRes.localMilePlusAuthLink,
              securityCode: initRes.securityCode,
            };
            if (target.id) {
              await adminDb.collection('companies').doc(companyId).collection('contacts').doc(target.id).update(contactUpdates).catch(() => {});
              await adminDb.collection('leads').doc(companyId).collection('contacts').doc(target.id).update(contactUpdates).catch(() => {});
            }
          }
        }
      } catch (authErr) {
        console.warn(`[LocalMile Reactivation] Could not handle contact activation for ${target.email}:`, authErr);
      }
    }

    // 5. Restore Lead / Company status if current status is "Lost"
    let statusRestored = false;
    let restoredStatus: string | null = null;

    const isLostStatus = (s?: string | null): boolean => {
      if (!s || typeof s !== 'string') return false;
      const lower = s.trim().toLowerCase();
      return (
        lower === 'lost' ||
        lower === 'lost customer' ||
        lower === 'customer lost' ||
        lower === 'lor' ||
        lower.includes('lost') ||
        lower.includes('lor') ||
        lower === 'unqualified' ||
        lower === 'email brush off' ||
        lower === 'out of territory' ||
        lower.includes('cancelled') ||
        lower.includes('cancellation')
      );
    };

    const compDocRef = adminDb.collection('companies').doc(companyId);
    const leadDocRef = adminDb.collection('leads').doc(companyId);

    const [compSnap, leadSnap] = await Promise.all([compDocRef.get(), leadDocRef.get()]);

    const activeSnaps = [
      ...(leadSnap.exists ? [{ ref: leadDocRef, snap: leadSnap, isCompany: false }] : []),
      ...(compSnap.exists ? [{ ref: compDocRef, snap: compSnap, isCompany: true }] : []),
    ];

    for (const item of activeSnaps) {
      const d = item.snap.data() || {};
      const currentCustStatus = d.customerStatus;
      const currentRawStatus = d.status;
      const isCurrentlyLost = isLostStatus(currentCustStatus) || isLostStatus(currentRawStatus);

      if (isCurrentlyLost) {
        let activities: any[] = [];
        try {
          const actSnap = await item.ref.collection('activity').limit(50).get();
          activities = actSnap.docs.map(doc => doc.data());
        } catch (e) {
          console.warn(`[LocalMile Reactivation] Could not fetch activities:`, e);
        }

        const resolvedStatus = resolvePreLossStatus(d, activities);
        restoredStatus = resolvedStatus;
        statusRestored = true;

        const statusUpdates: any = {
          status: resolvedStatus,
          customerStatus: resolvedStatus,
          statusReason: '',
          updatedAt: nowIso,
        };

        if (d.cancellationTheme || d.cancellationReason || d.cancellationdate) {
          statusUpdates.cancellationTheme = null;
          statusUpdates.cancellationThemeId = null;
          statusUpdates.cancellationCategory = null;
          statusUpdates.cancellationWhyId = null;
          statusUpdates.cancellationReason = null;
          statusUpdates.cancellationReasonId = null;
          statusUpdates.cancellationdate = null;
        }

        const historyEntry = {
          id: `sh-${Date.now()}`,
          oldStatus: currentCustStatus || currentRawStatus || 'Lost',
          newStatus: resolvedStatus,
          date: nowIso,
          author: reactivatedBy,
          reason: 'LocalMile reactivation: Restored status from Lost to pre-loss status',
        };
        statusUpdates.statusHistory = FieldValue.arrayUnion(historyEntry);

        await item.ref.update(statusUpdates);
        console.log(`[LocalMile Reactivation] Restored ${item.isCompany ? 'company' : 'lead'} ${companyId} status from '${currentCustStatus || currentRawStatus}' to '${resolvedStatus}'.`);

        await item.ref.collection('activity').add({
          type: 'Update',
          notes: `Status restored from ${currentCustStatus || currentRawStatus || 'Lost'} to ${resolvedStatus} upon LocalMile reactivation by ${reactivatedBy}.`,
          author: reactivatedBy,
          createdAt: nowIso,
          date: nowIso,
        }).catch(() => {});
      }
    }

    // 6. Log Activity in ProspectPlus Firestore
    try {
      const activityNotes = `Company account was reactivated in LocalMile database by ${reactivatedBy}. ${
        statusRestored ? `Status restored to ${restoredStatus}. ` : ''
      }${
        scheduledJobsReactivatedCount > 0 ? `Restored ${scheduledJobsReactivatedCount} scheduled job(s). ` : ''
      }${updatedUserEmails.length > 0 ? `Re-enabled user(s): ${updatedUserEmails.join(', ')}. ` : ''}${
        provisionedEmails.length > 0
          ? `Provisioned new LocalMile access for: ${provisionedEmails.join(', ')}. `
          : ''
      }${
        resentEmails.length > 0
          ? `Sent activation email to: ${resentEmails.join(', ')}.`
          : ''
      }`.trim();

      const activityPayload = {
        type: 'Update',
        notes: activityNotes,
        author: reactivatedBy,
        createdAt: nowIso,
        date: nowIso,
      };

      if (compSnap.exists) {
        await compDocRef.collection('activity').add(activityPayload);
      }
      if (leadSnap.exists) {
        await leadDocRef.collection('activity').add(activityPayload);
      }
    } catch (actErr) {
      console.warn(`[LocalMile Reactivation] Failed to log activity:`, actErr);
    }

    return {
      success: true,
      message: `Successfully reactivated company ${companyId} in LocalMile database.${statusRestored ? ` Restored status to ${restoredStatus}.` : ''}`,
      data: {
        companyId,
        scheduledJobsReactivatedCount,
        reEnabledUsers: updatedUserEmails,
        provisionedEmails,
        resentEmails,
        statusRestored,
        restoredStatus,
      },
    };
  } catch (error: any) {
    console.error(`[LocalMile Reactivation Error] Fatal error reactivating company ${companyId}:`, error);
    return {
      success: false,
      message: error?.message || 'Failed to reactivate company in LocalMile database.',
    };
  }
}

export interface DeactivateLocalMileCompanyOptions {
  companyId: string;
  deactivatedBy?: string;
  reason?: string;
  deactivateScheduledJobs?: boolean;
}

/**
 * Deactivates an entire company account in LocalMile without cancelling the lead/customer in ProspectPlus.
 * - Sets company status to 'cancelled' in localmile-plus Firestore
 * - Disables and cancels all user records in localmile-plus Firestore
 * - Invokes external LocalMile deactivation API for every contact/user email
 * - Inactivates all scheduled pickup jobs in LocalMile Plus
 * - Updates contact accessToLocalMile to 'no' in ProspectPlus Firestore & NetSuite
 * - Logs audit trail activity in ProspectPlus
 */
export async function deactivateLocalMileCompany(
  options: DeactivateLocalMileCompanyOptions
): Promise<{ success: boolean; message: string; data?: any }> {
  const {
    companyId,
    deactivatedBy = 'ProspectPlus Staff',
    reason = 'Manual LocalMile account deactivation',
    deactivateScheduledJobs = true,
  } = options;

  if (!companyId) {
    return { success: false, message: 'companyId is required.' };
  }

  try {
    const db = getLocalMilePlusDb();
    const adminDb = getFirestore(adminApp);
    const nowIso = new Date().toISOString();

    const candidateEmails = new Set<string>();

    // 1. Update Company doc in localmile-plus
    const companyRef = db.collection('companies').doc(String(companyId));
    const companySnap = await companyRef.get().catch(() => null);

    if (companySnap && companySnap.exists) {
      await companyRef.update({
        status: 'cancelled',
        cancelled: true,
        deactivatedAt: nowIso,
        deactivatedBy,
        deactivationReason: reason,
        updatedAt: nowIso,
      }).catch(e => console.warn(`[LocalMile Deactivation] Company doc update warning:`, e));
    }

    // 2. Fetch and disable users in localmile-plus
    const [byCompanyId, byCustomerId] = await Promise.all([
      db.collection('users').where('companyId', '==', String(companyId)).get().catch(() => null),
      db.collection('users').where('customer_id', '==', String(companyId)).get().catch(() => null),
    ]);

    const userDocs = [
      ...(byCompanyId?.docs || []),
      ...(byCustomerId?.docs || []),
    ];

    const disabledUsers: string[] = [];
    const seenUserIds = new Set<string>();

    for (const doc of userDocs) {
      if (!seenUserIds.has(doc.id)) {
        seenUserIds.add(doc.id);
        const u = doc.data() || {};
        if (u.email && typeof u.email === 'string' && u.email.includes('@')) {
          candidateEmails.add(u.email.trim().toLowerCase());
        }
        await doc.ref.update({
          status: 'cancelled',
          disabled: true,
          updatedAt: nowIso,
        }).catch(e => console.warn(`[LocalMile Deactivation] User doc update warning:`, e));
        disabledUsers.push(u.email || doc.id);
      }
    }

    // 3. Collect emails from ProspectPlus contacts
    const [compContactsSnap, leadContactsSnap] = await Promise.all([
      adminDb.collection('companies').doc(companyId).collection('contacts').get().catch(() => null),
      adminDb.collection('leads').doc(companyId).collection('contacts').get().catch(() => null),
    ]);

    const prospectContacts = [
      ...(compContactsSnap?.docs || []),
      ...(leadContactsSnap?.docs || []),
    ];

    for (const cDoc of prospectContacts) {
      const cData = cDoc.data() || {};
      if (cData.email && typeof cData.email === 'string' && cData.email.includes('@')) {
        candidateEmails.add(cData.email.trim().toLowerCase());
      }
      // Update contact access in Firestore
      if (cData.accessToLocalMile === 'yes') {
        await cDoc.ref.update({
          accessToLocalMile: 'no',
          updatedAt: nowIso,
        }).catch(() => {});
      }
    }

    // 4. Call external cloud functions / APIs for user revocation
    const revokedEmails: string[] = [];
    const targetUrl = "https://us-central1-localmile-plus.cloudfunctions.net/deactivateExternalUserAccount";
    const apiKey = process.env.LOCALMILE_PLUS_API_KEY || "f7d8c2e1b0a943ef8215d6c7b8a90123fe456789abcd0123456789abcdef0123";

    for (const email of Array.from(candidateEmails)) {
      try {
        const response = await fetch(targetUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-api-key": apiKey,
          },
          body: JSON.stringify({
            email,
            leadId: companyId,
            customer_id: companyId,
          }),
        });
        if (response.ok) {
          revokedEmails.push(email);
        }
      } catch (apiErr) {
        console.warn(`[LocalMile Deactivation] API error for ${email}:`, apiErr);
      }
    }

    // 5. Inactivate Scheduled Jobs in LocalMile Plus
    let scheduledJobsDeactivated = 0;
    if (deactivateScheduledJobs) {
      try {
        const { deactivateLocalMileScheduledJobs } = await import('@/services/localmile-scheduled-jobs-service');
        const jobResult = await deactivateLocalMileScheduledJobs(companyId, {
          reason: `LocalMile account deactivated: ${reason}`,
          deactivatedBy,
        });
        scheduledJobsDeactivated = jobResult.deactivatedCount;
      } catch (jobErr) {
        console.warn(`[LocalMile Deactivation] Failed to deactivate scheduled jobs:`, jobErr);
      }
    }

    // 6. Update Lead / Company document flags in ProspectPlus
    const compDocRef = adminDb.collection('companies').doc(companyId);
    const leadDocRef = adminDb.collection('leads').doc(companyId);
    const [compSnap, leadSnap] = await Promise.all([compDocRef.get(), leadDocRef.get()]);

    const leadUpdates: Record<string, any> = {
      localMileAccess: 'no',
      localMileTrialStopped: true,
      localMileDeactivated: true,
      localMileDeactivatedAt: nowIso,
      localMileDeactivatedBy: deactivatedBy,
      localMileDeactivationReason: reason,
      updatedAt: nowIso,
    };

    if (compSnap.exists) {
      await compDocRef.update(leadUpdates).catch(() => {});
    }
    if (leadSnap.exists) {
      await leadDocRef.update(leadUpdates).catch(() => {});
    }

    // 7. Log Activity in ProspectPlus
    try {
      const activityNotes = `LocalMile account was deactivated for this company by ${deactivatedBy}. Reason: "${reason}". Revoked ${candidateEmails.size} user credential(s) and inactivated ${scheduledJobsDeactivated} scheduled job(s).`;
      const activityPayload = {
        type: 'Update',
        notes: activityNotes,
        author: deactivatedBy,
        createdAt: nowIso,
        date: nowIso,
      };

      if (compSnap.exists) {
        await compDocRef.collection('activity').add(activityPayload);
      }
      if (leadSnap.exists) {
        await leadDocRef.collection('activity').add(activityPayload);
      }
    } catch (actErr) {
      console.warn(`[LocalMile Deactivation] Failed to log activity:`, actErr);
    }

    return {
      success: true,
      message: `Successfully deactivated company ${companyId} in LocalMile database.`,
      data: {
        companyId,
        revokedEmails: Array.from(candidateEmails),
        scheduledJobsDeactivated,
        disabledUsers,
      },
    };
  } catch (error: any) {
    console.error(`[LocalMile Deactivation Error] Fatal error deactivating company ${companyId}:`, error);
    return {
      success: false,
      message: error?.message || 'Failed to deactivate company in LocalMile database.',
    };
  }
}

