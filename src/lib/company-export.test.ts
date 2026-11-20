import assert from 'node:assert/strict';
import {
  buildCompaniesCsv,
  resolveCompanyExportStatus,
  resolveCompanyPendingRequest,
} from './company-export';
import type { Lead } from './types';

function makeCompany(overrides: Partial<Lead>): Lead {
  return {
    id: 'comp-1',
    companyName: 'Acme Logistics',
    status: 'Won',
    customerStatus: 'Signed',
    profile: 'Company profile',
    ...overrides,
  };
}

// 1. resolveCompanyExportStatus preserves Signed and other statuses
assert.equal(resolveCompanyExportStatus(makeCompany({ customerStatus: 'Signed', status: 'Won' })), 'Signed');
assert.equal(resolveCompanyExportStatus(makeCompany({ customerStatus: 'Lost Customer', status: 'Lost Customer' })), 'Lost Customer');
assert.equal(resolveCompanyExportStatus(makeCompany({ customerStatus: undefined, status: 'Lost' })), 'Lost');
assert.equal(resolveCompanyExportStatus(makeCompany({ customerStatus: 'Inactive', status: 'New' })), 'Inactive');

// 2. resolveCompanyPendingRequest surfaces cancellation & service change flags
assert.equal(resolveCompanyPendingRequest(makeCompany({ cancellationRequested: true })), 'Cancellation Requested');
assert.equal(
  resolveCompanyPendingRequest(makeCompany({ cancellationRequested: true, serviceChangeRequested: true })),
  'Cancellation Requested; Service Change Requested'
);
assert.equal(resolveCompanyPendingRequest(makeCompany({})), '');

// 3. buildCompaniesCsv outputs both Signed and Lost Customer / other statuses in CSV
const companies: Lead[] = [
  makeCompany({
    id: 'comp-signed',
    prospectPlusId: 'PP-100',
    companyName: 'Signed Co, Pty Ltd',
    customerStatus: 'Signed',
    status: 'Won',
    franchisee: 'Sydney CBD',
    address: { street: '10 George St', city: 'Sydney', state: 'NSW', zip: '2000', country: 'Australia' },
    services: [{ name: 'AMPO' }, { name: 'PMPO' }] as any,
  }),
  makeCompany({
    id: 'comp-lost',
    prospectPlusId: 'PP-200',
    companyName: 'Lost Co',
    customerStatus: 'Lost Customer',
    status: 'Lost Customer',
    cancellationdate: '2026-10-15T00:00:00.000Z',
    cancellationReason: 'Switched carrier',
  }),
];

const csv = buildCompaniesCsv(companies);
const lines = csv.split('\n');
assert.equal(lines.length, 3);
assert.ok(lines[0].includes('Company Name,Status,Pending Request'));
assert.ok(lines[1].includes('"Signed Co, Pty Ltd",Signed,'));
assert.ok(lines[1].includes('AMPO; PMPO'));
assert.ok(lines[2].includes('Lost Co,Lost Customer,'));
assert.ok(lines[2].includes('2026-10-15,Switched carrier'));

console.log('company-export.test.ts passed!');
