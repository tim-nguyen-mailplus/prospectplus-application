import type { TaggedAddress } from '@/lib/types';

function normalizeAddressPart(value?: string | null): string {
  if (!value || value === 'undefined' || value === 'null') return '';
  return String(value).trim().toLowerCase().replace(/\s+/g, ' ');
}

function buildAddressSignature(addr: Partial<TaggedAddress>): string {
  return [
    normalizeAddressPart(addr.tag),
    normalizeAddressPart(addr.address1),
    normalizeAddressPart(addr.street),
    normalizeAddressPart(addr.city),
    normalizeAddressPart(addr.state),
    normalizeAddressPart(addr.zip),
  ].join('|');
}

function hasAnyAddressContent(addr: unknown): addr is TaggedAddress {
  if (!addr || typeof addr !== 'object') return false;
  const a = addr as Partial<TaggedAddress>;
  return Boolean(
    a.street?.trim() ||
      a.address1?.trim() ||
      a.city?.trim() ||
      a.state?.trim() ||
      a.zip?.trim()
  );
}

/**
 * Merges additional addresses stored in the parent document's `additionalAddresses`
 * array field with documents from the `addresses` subcollection.
 *
 * Subcollection records take precedence on matching `id` or identical normalized
 * `(tag, address1, street, city, state, zip)` signature.
 */
export function mergeAdditionalAddresses(
  docAddresses?: TaggedAddress[] | null,
  subcollectionAddresses?: TaggedAddress[] | null
): TaggedAddress[] {
  const merged: TaggedAddress[] = [];
  const seenIds = new Set<string>();
  const seenSignatures = new Set<string>();

  const pushUnique = (raw: unknown, fallbackIndex: number, prefix: string) => {
    if (!hasAnyAddressContent(raw)) return;
    const id = raw.id !== undefined && raw.id !== null && String(raw.id).trim() !== ''
      ? String(raw.id).trim()
      : `${prefix}-${fallbackIndex}`;

    if (seenIds.has(id)) return;

    const signature = buildAddressSignature(raw);
    if (signature !== '|||||' && seenSignatures.has(signature)) return;

    seenIds.add(id);
    if (signature !== '|||||') {
      seenSignatures.add(signature);
    }

    merged.push({
      ...raw,
      id,
      tag: (raw.tag || 'Additional Address').trim(),
    });
  };

  if (Array.isArray(subcollectionAddresses)) {
    subcollectionAddresses.forEach((addr, idx) => pushUnique(addr, idx, 'sub'));
  }

  if (Array.isArray(docAddresses)) {
    docAddresses.forEach((addr, idx) => pushUnique(addr, idx, 'doc'));
  }

  return merged;
}
