import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';
import { normalizeToE164AU } from '@/lib/phone-utils';
import type { CallClassificationCategory } from '@/lib/types';

export interface ClassifiedPhoneLookupResult {
  normalizedPhone: string;
  classification: CallClassificationCategory;
  label: string;
}

/**
 * Normalizes a raw phone number to canonical E.164 (+61... for AU) for use as
 * the deterministic document ID in `classified_phone_numbers`.
 */
export function normalizeClassifiedPhoneKey(rawPhone: string | null | undefined): string {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed) return '';
  const e164 = normalizeToE164AU(trimmed);
  if (e164) return e164;
  const digits = trimmed.replace(/\D/g, '');
  return digits ? `+${digits}` : '';
}

/**
 * Looks up whether a phone number has been permanently classified
 * (e.g. receiver, non_customer, internal, spam) so future unmatched calls
 * are auto-suppressed from the UnassignedCallDialog pop-up.
 */
export async function lookupClassifiedPhoneNumber(
  rawPhone: string | null | undefined
): Promise<ClassifiedPhoneLookupResult | null> {
  const normalizedPhone = normalizeClassifiedPhoneKey(rawPhone);
  if (!normalizedPhone) return null;

  try {
    const db = getFirestore(adminApp);
    const snap = await db.collection('classified_phone_numbers').doc(normalizedPhone).get();
    if (!snap.exists) return null;

    const data = snap.data() || {};
    const classification = data.classification as CallClassificationCategory | undefined;
    if (!classification) return null;

    return {
      normalizedPhone,
      classification,
      label: String(data.label || ''),
    };
  } catch (err) {
    console.warn('[Call Classification] Failed to lookup classified phone number:', err);
    return null;
  }
}

/**
 * Increments hitCount and updates lastCallAt when an incoming/outgoing call
 * matches a previously classified phone number.
 */
export async function recordClassifiedPhoneHit(
  normalizedPhone: string,
  callDateIso?: string
): Promise<void> {
  if (!normalizedPhone) return;
  try {
    const db = getFirestore(adminApp);
    await db
      .collection('classified_phone_numbers')
      .doc(normalizedPhone)
      .set(
        {
          hitCount: FieldValue.increment(1),
          lastCallAt: callDateIso || new Date().toISOString(),
        },
        { merge: true }
      );
  } catch (err) {
    console.warn('[Call Classification] Non-fatal hitCount increment error:', err);
  }
}
