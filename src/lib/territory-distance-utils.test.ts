import assert from 'node:assert';
import {
  calculateDistanceInKm,
  getPostcodeCoordinates,
  isMailPlusCorporateLead,
  matchesTerritory,
  evaluateLeadTerritory,
  exportTerritoryAuditToCSV,
} from './territory-distance-utils';
import type { Lead, Franchisee } from './types';

console.log('Running territory-distance-utils tests...');

// 1. Distance Calculation (Haversine)
// Sydney CBD (-33.8688, 151.2093) to Parramatta (-33.8150, 151.0000) is approx ~20-22 km
const distSydneyToParra = calculateDistanceInKm(-33.8688, 151.2093, -33.8150, 151.0000);
assert(distSydneyToParra > 18 && distSydneyToParra < 25, `Distance was ${distSydneyToParra}, expected between 18 and 25 km`);

// Same point distance should be 0
assert.strictEqual(calculateDistanceInKm(-33.8688, 151.2093, -33.8688, 151.2093), 0);

// 2. Postcode coordinates lookup
const waterlooCoords = getPostcodeCoordinates('2017', 'NSW');
assert(waterlooCoords.lat < -33.8 && waterlooCoords.lat > -34.0, 'Waterloo lat should be around Sydney south');

const melbCoords = getPostcodeCoordinates('3000', 'VIC');
assert(melbCoords.lat < -37.0 && melbCoords.lng > 144.0, 'Melbourne lat/lng should be Victorian');

// 3. isMailPlusCorporateLead check
assert.strictEqual(isMailPlusCorporateLead({ franchisee: 'MailPlus Pty Ltd' } as any), true);
assert.strictEqual(isMailPlusCorporateLead({ franchisee: 'MailPlus Pty. Ltd.' } as any), true);
assert.strictEqual(isMailPlusCorporateLead({ franchisee_id: '435' } as any), true);
assert.strictEqual(isMailPlusCorporateLead({ franchiseeInternalId: '435' } as any), true);
assert.strictEqual(isMailPlusCorporateLead({ franchisee: 'MailPlus Sydney South' } as any), false);
assert.strictEqual(isMailPlusCorporateLead({ franchisee: 'MailPlus Waterloo', franchisee_id: '410' } as any), false);

// 4. Territory matching
const territories = [
  { suburbs: 'ALEXANDRIA', post_code: '2015', state: 'NSW' },
  { suburbs: 'WATERLOO, ZETLAND', post_code: '2017', state: 'NSW' },
];
assert.strictEqual(matchesTerritory(territories as any, 'Alexandria', 'NSW', '2015'), true);
assert.strictEqual(matchesTerritory(territories as any, 'Waterloo', 'NSW', '2017'), true);
assert.strictEqual(matchesTerritory(territories as any, 'Zetland', 'NSW', '2017'), true);
assert.strictEqual(matchesTerritory(territories as any, 'Bondi', 'NSW', '2026'), false);

// 5. Evaluate Lead Territory (Single Zee, Multiple Zees, Out of Territory)
const mockFranchisees: Franchisee[] = [
  {
    internalId: '401',
    name: 'MailPlus Alexandria',
    mainContact: 'John Doe',
    email: 'alex@mailplus.com.au',
    mobile: '0400000000',
    isCompanyOwned: false,
    commissionRate: 0.1,
    salesRepAssigned: '',
    activeProjects: [],
    mpExpressActivated: true,
    territoryRaw: '',
    territoryJson: [
      { suburbs: 'ALEXANDRIA', post_code: '2015', state: 'NSW', primary_op: [], next_day: true, lat: -33.908, lng: 151.196 },
      { suburbs: 'ROSEBERY', post_code: '2018', state: 'NSW', primary_op: [], next_day: true, lat: -33.918, lng: 151.203 },
    ],
    mpStarTrackActivated: false,
    starTrackSuburbRaw: '',
    starTrackSuburbsJson: [],
    ausPostSuburbsRaw: '',
    ausPostSuburbsJson: [],
  },
  {
    internalId: '402',
    name: 'MailPlus Waterloo',
    mainContact: 'Jane Smith',
    email: 'waterloo@mailplus.com.au',
    mobile: '0400000001',
    isCompanyOwned: false,
    commissionRate: 0.1,
    salesRepAssigned: '',
    activeProjects: [],
    mpExpressActivated: true,
    territoryRaw: '',
    territoryJson: [
      // Shared overlap on Rosebery
      { suburbs: 'ROSEBERY', post_code: '2018', state: 'NSW', primary_op: [], next_day: true, lat: -33.918, lng: 151.203 },
      { suburbs: 'WATERLOO', post_code: '2017', state: 'NSW', primary_op: [], next_day: true, lat: -33.901, lng: 151.207 },
    ],
    mpStarTrackActivated: false,
    starTrackSuburbRaw: '',
    starTrackSuburbsJson: [],
    ausPostSuburbsRaw: '',
    ausPostSuburbsJson: [],
  },
];

// Single Match
const singleLead: Lead = {
  id: 'lead-1',
  companyName: 'Alexandria Logistics',
  status: 'New',
  profile: '',
  address: { city: 'Alexandria', state: 'NSW', zip: '2015', street: '10 Botany Rd', country: 'Australia' },
  franchisee: 'MailPlus Pty Ltd',
  franchisee_id: '435',
};
const singleRes = evaluateLeadTerritory(singleLead, mockFranchisees);
assert.strictEqual(singleRes.matchType, 'single_zee');
assert.strictEqual(singleRes.matchedFranchisees.length, 1);
assert.strictEqual(singleRes.matchedFranchisees[0].internalId, '401');
assert.strictEqual(singleRes.distanceOutsideKm, 0);

// Multiple Zees Match (Rosebery covered by both 401 and 402)
const multiLead: Lead = {
  id: 'lead-2',
  companyName: 'Rosebery Design Studio',
  status: 'New',
  profile: '',
  address: { city: 'Rosebery', state: 'NSW', zip: '2018', street: '55 Dunning Ave', country: 'Australia' },
  franchisee: 'MailPlus Pty Ltd',
  franchisee_id: '435',
};
const multiRes = evaluateLeadTerritory(multiLead, mockFranchisees);
assert.strictEqual(multiRes.matchType, 'multiple_zees');
assert.strictEqual(multiRes.matchedFranchisees.length, 2);
assert.strictEqual(multiRes.distanceOutsideKm, 0);

// Out of Territory Lead (Bondi - 2026, roughly 6-8 km from Rosebery/Alexandria)
const ootLead: Lead = {
  id: 'lead-3',
  companyName: 'Bondi Surf Shop',
  status: 'Out of Territory',
  profile: '',
  address: { city: 'Bondi', state: 'NSW', zip: '2026', street: '100 Campbell Pde', country: 'Australia' },
  franchisee: 'MailPlus Pty Ltd',
  franchisee_id: '435',
  latitude: -33.891,
  longitude: 151.277,
};
const ootRes = evaluateLeadTerritory(ootLead, mockFranchisees);
assert.strictEqual(ootRes.matchType, 'out_of_territory');
assert.strictEqual(ootRes.matchedFranchisees.length, 0);
assert(ootRes.distanceOutsideKm > 0, `Distance was ${ootRes.distanceOutsideKm}, expected > 0 km`);
assert(ootRes.nearestFranchisee !== null, 'Should identify nearest franchisee');
console.log(`Bondi is ${ootRes.distanceOutsideKm} km from nearest territory (${ootRes.nearestFranchisee?.name} - ${ootRes.nearestSuburb?.suburb})`);

// 6. WA Perth Hills Test: Mundaring WA 6073 vs Kewdale (High Wycombe 6057 / Bellevue 6056)
const waFranchisee: Franchisee = {
  internalId: '1785179',
  name: 'MailPlus Kewdale',
  mainContact: 'Dave',
  email: 'kewdale@mailplus.com.au',
  mobile: '0400000002',
  isCompanyOwned: false,
  commissionRate: 0.1,
  salesRepAssigned: '',
  activeProjects: [],
  mpExpressActivated: true,
  territoryRaw: '',
  territoryJson: [
    { suburbs: 'HIGH WYCOMBE', post_code: '6057', state: 'WA', primary_op: [], next_day: true },
    { suburbs: 'BELLEVUE', post_code: '6056', state: 'WA', primary_op: [], next_day: true },
    { suburbs: 'MIDLAND', post_code: '6056', state: 'WA', primary_op: [], next_day: true },
  ],
  mpStarTrackActivated: false,
  starTrackSuburbRaw: '',
  starTrackSuburbsJson: [],
  ausPostSuburbsRaw: '',
  ausPostSuburbsJson: [],
};

const mundaringLead: Lead = {
  id: 'lead-mundaring',
  companyName: 'Community Bank Mundaring',
  status: 'Out of Territory',
  profile: '',
  address: { city: 'Mundaring', state: 'WA', zip: '6073', street: '6945 Great Eastern Hwy', country: 'Australia' },
  franchisee: 'MailPlus Pty Ltd',
  franchisee_id: '435',
};

const mundaringRes = evaluateLeadTerritory(mundaringLead, [waFranchisee]);
assert.strictEqual(mundaringRes.matchType, 'out_of_territory');
assert.strictEqual(mundaringRes.nearestFranchisee?.internalId, '1785179');
assert(mundaringRes.distanceOutsideKm >= 14 && mundaringRes.distanceOutsideKm <= 18, `Expected distance ~15-18 km, got ${mundaringRes.distanceOutsideKm} km`);
console.log(`Mundaring WA is ${mundaringRes.distanceOutsideKm} km from nearest territory (${mundaringRes.nearestFranchisee?.name} - ${mundaringRes.nearestSuburb?.suburb})`);

// 7. CSV Export
const csv = exportTerritoryAuditToCSV([singleRes, multiRes, ootRes, mundaringRes]);
assert(csv.includes('Alexandria Logistics'), 'CSV should contain Alexandria Logistics');
assert(csv.includes('Community Bank Mundaring'), 'CSV should contain Community Bank Mundaring');
assert(csv.includes('Single Zee Match'), 'CSV should contain Single Zee Match');
assert(csv.includes('Multiple Franchisees'), 'CSV should contain Multiple Franchisees');
assert(csv.includes('Out of Territory'), 'CSV should contain Out of Territory');

console.log('✅ All territory-distance-utils tests passed successfully!');
