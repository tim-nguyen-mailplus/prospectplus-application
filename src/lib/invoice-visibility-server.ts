import type { Firestore } from 'firebase-admin/firestore';
import {
  filterInvoicesByOwnershipPeriod,
  isUnrestrictedInvoiceViewer,
  type FranchiseeOwnershipRecord,
} from '@/lib/invoice-visibility';
import type { Invoice, Lead, UserProfile } from '@/lib/types';

export async function loadFranchiseeOwnershipRecords(
  db: Firestore
): Promise<FranchiseeOwnershipRecord[]> {
  const snap = await db
    .collection('franchisees')
    .select(
      'internalId',
      'name',
      'currentOwnerUserId',
      'currentOwnerStartDate',
      'ownershipHistory'
    )
    .get()
    .catch(() => null);

  if (!snap || snap.empty) return [];

  return snap.docs.map((doc) => {
    const data = doc.data() || {};
    return {
      id: doc.id,
      internalId: data.internalId ? String(data.internalId) : doc.id,
      name: data.name ? String(data.name) : undefined,
      currentOwnerUserId: data.currentOwnerUserId ? String(data.currentOwnerUserId) : undefined,
      currentOwnerStartDate: data.currentOwnerStartDate
        ? String(data.currentOwnerStartDate)
        : undefined,
      ownershipHistory: Array.isArray(data.ownershipHistory) ? data.ownershipHistory : [],
    };
  });
}

export async function loadUserProfileForVisibility(
  db: Firestore,
  uid?: string | null,
  email?: string | null
): Promise<Partial<UserProfile> | null> {
  if (uid) {
    const doc = await db.collection('users').doc(uid).get().catch(() => null);
    if (doc && doc.exists) {
      return { uid: doc.id, ...(doc.data() || {}) } as Partial<UserProfile>;
    }
  }
  if (email) {
    const snap = await db
      .collection('users')
      .where('email', '==', email.trim().toLowerCase())
      .limit(1)
      .get()
      .catch(() => null);
    if (snap && !snap.empty) {
      const doc = snap.docs[0];
      return { uid: doc.id, ...(doc.data() || {}) } as Partial<UserProfile>;
    }
  }
  return null;
}

export async function filterInvoicesForUserServer<T extends Partial<Invoice> & Record<string, any>>(
  db: Firestore,
  invoices: T[],
  userProfile: Partial<UserProfile> | null | undefined,
  companyOrLead?: Partial<Lead> & Record<string, any>,
  preloadedFranchisees?: FranchiseeOwnershipRecord[]
): Promise<T[]> {
  if (!invoices.length) return invoices;
  if (!userProfile || isUnrestrictedInvoiceViewer(userProfile)) return invoices;

  const franchisees = preloadedFranchisees ?? (await loadFranchiseeOwnershipRecords(db));
  return filterInvoicesByOwnershipPeriod(invoices, userProfile, franchisees, companyOrLead);
}
