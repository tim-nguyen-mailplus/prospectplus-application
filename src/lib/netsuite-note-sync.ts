import type { Firestore } from 'firebase-admin/firestore';
import { sendCompanyCustomerUpdateToNetSuite } from '@/services/netsuite';

export interface SyncRecordNoteToNetSuiteParams {
  db: Firestore;
  collectionName: 'companies' | 'leads';
  recordId: string;
  noteTitle: string;
  noteBody: string;
  userEmail?: string;
}

/**
 * Fetches the parent company/lead record from Firestore and dispatches a NetSuite
 * Scriptlet 1900 `updateCustomer` call with the note title, note body, and user email.
 */
export async function syncRecordNoteToNetSuite(
  params: SyncRecordNoteToNetSuiteParams
): Promise<void> {
  const { db, collectionName, recordId, noteTitle, noteBody, userEmail } = params;
  if (!recordId) return;

  try {
    const recordSnap = await db.collection(collectionName).doc(recordId).get();
    if (!recordSnap.exists) return;

    const recordData = recordSnap.data() || {};
    await sendCompanyCustomerUpdateToNetSuite({
      internalId:
        recordData.internalId ||
        recordData.internalid ||
        recordData.netsuiteId ||
        (/^\d+$/.test(String(recordId)) ? String(recordId) : '') ||
        recordId,
      companyName: recordData.companyName || '',
      abn: recordData.abn || '',
      email: recordData.customerServiceEmail || recordData.email || '',
      serviceEmail: recordData.customerServiceEmail || recordData.email || '',
      accountsEmail: recordData.customerEmail || '',
      phone: recordData.customerPhone || recordData.phone || '',
      website: recordData.websiteUrl || recordData.website || '',
      industry: recordData.industryCategory || '',
      franchiseeId: recordData.franchisee_id || recordData.franchiseeId || '',
      prospectPlusId: recordData.prospectPlusId || recordId,
      noteTitle,
      noteBody,
      noteAuthorId: '1952193',
      userEmail: userEmail?.trim() || undefined,
    });
  } catch (nsErr) {
    console.error(
      `[NetSuite Note Sync Error] Failed to sync note to NetSuite for ${collectionName}/${recordId}:`,
      nsErr
    );
  }
}
