import type { Firestore } from 'firebase-admin/firestore';
import {
  MULTISITE_ACCOUNT_MANAGER_UID,
  MULTISITE_ACCOUNT_MANAGER_EMAIL,
  MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME,
} from '@/lib/constants';

export interface ResolvedMultisiteManager {
  uid: string;
  displayName: string;
  email: string;
  calendlyLink: string | null;
}

/**
 * Resolves the MultiSite Account Manager user (Michael.OHalloran@mailplus.com.au)
 * using the Firebase Admin SDK, falling back to MULTISITE_ACCOUNT_MANAGER_UID.
 */
export async function resolveMultisiteAccountManagerAdmin(
  db: Firestore
): Promise<ResolvedMultisiteManager> {
  try {
    const usersRef = db.collection('users');
    const emailCandidates = [
      MULTISITE_ACCOUNT_MANAGER_EMAIL,
      MULTISITE_ACCOUNT_MANAGER_EMAIL.toLowerCase(),
    ];

    const emailSnap = await usersRef.where('email', 'in', emailCandidates).limit(1).get();
    if (!emailSnap.empty) {
      const docSnap = emailSnap.docs[0];
      const data = docSnap.data() || {};
      const displayName =
        data.displayName ||
        `${data.firstName || ''} ${data.lastName || ''}`.trim() ||
        MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME;
      return {
        uid: data.uid || docSnap.id,
        displayName,
        email: data.email || MULTISITE_ACCOUNT_MANAGER_EMAIL,
        calendlyLink: data.calendlyLink || data.calendly || null,
      };
    }

    const uidSnap = await usersRef.doc(MULTISITE_ACCOUNT_MANAGER_UID).get();
    if (uidSnap.exists && uidSnap.data()) {
      const data = uidSnap.data()!;
      const displayName =
        data.displayName ||
        `${data.firstName || ''} ${data.lastName || ''}`.trim() ||
        MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME;
      return {
        uid: data.uid || uidSnap.id,
        displayName,
        email: data.email || MULTISITE_ACCOUNT_MANAGER_EMAIL,
        calendlyLink: data.calendlyLink || data.calendly || null,
      };
    }
  } catch (err) {
    console.warn('Failed to resolve multisite account manager (admin):', err);
  }

  return {
    uid: MULTISITE_ACCOUNT_MANAGER_UID,
    displayName: MULTISITE_ACCOUNT_MANAGER_FALLBACK_NAME,
    email: MULTISITE_ACCOUNT_MANAGER_EMAIL,
    calendlyLink: null,
  };
}
