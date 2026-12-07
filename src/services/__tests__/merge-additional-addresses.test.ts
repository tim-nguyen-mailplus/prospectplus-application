import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mergeAdditionalAddresses } from '@/lib/address-utils';
import type { TaggedAddress } from '@/lib/types';

describe('mergeAdditionalAddresses', () => {
  it('returns all document-level additionalAddresses when subcollection is empty (company 26071 case)', () => {
    const docAddresses: TaggedAddress[] = [
      { id: '321781', tag: 'H2H Delivery Address', address1: '', street: '78 Paisley St', city: 'Footscray', state: 'VIC', zip: '3011', country: 'Australia' },
      { id: '321782', tag: 'H2H Delivery Address', address1: 'BRAYBOOK COMMUNITY CENTRE', street: '107-139 Churchill Ave', city: 'Braybrook', state: 'VIC', zip: '3019', country: 'Australia' },
      { id: '828652', tag: 'Postal Address', address1: 'Unit 6', street: '1-13 Watton St', city: 'Werribee', state: 'VIC', zip: '3030', country: 'Australia' },
    ];

    const result = mergeAdditionalAddresses(docAddresses, []);
    assert.equal(result.length, 3);
    assert.deepEqual(
      result.map((a) => a.id),
      ['321781', '321782', '828652']
    );
  });

  it('deduplicates identical normalized addresses across subcollection and doc array, preferring subcollection', () => {
    const docAddresses: TaggedAddress[] = [
      { id: '321781', tag: 'H2H Delivery Address', address1: '', street: '78 Paisley St', city: 'Footscray', state: 'VIC', zip: '3011', country: 'Australia' },
      { id: '321782', tag: 'H2H Delivery Address', address1: 'BRAYBOOK COMMUNITY CENTRE', street: '107-139 Churchill Ave', city: 'Braybrook', state: 'VIC', zip: '3019', country: 'Australia' },
    ];
    const subAddresses: TaggedAddress[] = [
      { id: '979278', tag: 'H2H Delivery Address', address1: '', street: '78 Paisley St', city: 'Footscray', state: 'VIC', zip: '3011', country: 'Australia' },
    ];

    const result = mergeAdditionalAddresses(docAddresses, subAddresses);
    assert.equal(result.length, 2);
    assert.equal(result[0].id, '979278');
    assert.equal(result[1].id, '321782');
  });

  it('prefers subcollection record when both share the same id', () => {
    const docAddresses: TaggedAddress[] = [
      { id: 'addr-1', tag: 'H2H Delivery Address', street: '10 Old St', city: 'Melbourne', state: 'VIC', zip: '3000', country: 'Australia' },
    ];
    const subAddresses: TaggedAddress[] = [
      { id: 'addr-1', tag: 'H2H Delivery Address', street: '10 New St', city: 'Melbourne', state: 'VIC', zip: '3000', country: 'Australia' },
    ];

    const result = mergeAdditionalAddresses(docAddresses, subAddresses);
    assert.equal(result.length, 1);
    assert.equal(result[0].street, '10 New St');
  });

  it('keeps distinct tags at the same street address as separate entries', () => {
    const docAddresses: TaggedAddress[] = [
      { id: '1', tag: 'H2H Delivery Address', street: '90 Maribyrnong St', city: 'Footscray', state: 'VIC', zip: '3011', country: 'Australia' },
      { id: '2', tag: 'Postal Address', street: '90 Maribyrnong St', city: 'Footscray', state: 'VIC', zip: '3011', country: 'Australia' },
    ];

    const result = mergeAdditionalAddresses(docAddresses, []);
    assert.equal(result.length, 2);
  });

  it('handles undefined, null, and empty address entries safely', () => {
    const result = mergeAdditionalAddresses(undefined, [
      { id: 'empty', tag: 'Other', street: '', city: '', state: '', zip: '', country: '' },
    ]);
    assert.equal(result.length, 0);
  });
});
