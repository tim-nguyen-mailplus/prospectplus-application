import assert from 'assert';
import { evaluateDuplicateScore, cleanAbn, extractEmailDomain, normalizeCompanyName, extractCoreBrandName } from './duplicate-detector';

console.log('Running duplicate-detector tests...');

// 1. ABN Cleaning
assert.strictEqual(cleanAbn('12 345 678 901'), '12345678901');
assert.strictEqual(cleanAbn('ABN: 98-765-432-109'), '98765432109');
assert.strictEqual(cleanAbn(null), '');

// 2. Email Domain Extraction
assert.strictEqual(extractEmailDomain('john@acme.com.au'), 'acme.com.au');
assert.strictEqual(extractEmailDomain('support@techcorp.org'), 'techcorp.org');
assert.strictEqual(extractEmailDomain('user@gmail.com'), null);
assert.strictEqual(extractEmailDomain('user@outlook.com'), null);

// 3. Company Name Normalization & Core Brand Extraction
assert.strictEqual(normalizeCompanyName('Acme Logistics Pty Ltd'), 'acme logistics');
assert.strictEqual(normalizeCompanyName('Tech Solutions Incorporated'), 'tech solutions');
assert.strictEqual(normalizeCompanyName('MailPlus Pty. Ltd. - Waterloo'), 'mailplus waterloo');
assert.strictEqual(extractCoreBrandName('MailPlus Pty. Ltd. - Waterloo'), 'mailplus');

// 4. Exact ABN Match Test (100% High)
const abnMatch = evaluateDuplicateScore(
  { companyName: 'Acme Pty Ltd', abn: '12 345 678 901' },
  { companyName: 'Acme Logistics', abn: '12345678901' }
);
assert.strictEqual(abnMatch.isMatch, true);
assert.strictEqual(abnMatch.confidence, 'High');
assert.strictEqual(abnMatch.score, 100);
assert.ok(abnMatch.matchedCriteria.includes('Exact ABN Match'));

// 5. Triple Match: Company + Address + Email Domain (95% High)
const tripleMatch = evaluateDuplicateScore(
  {
    companyName: 'Apex Express Pty Ltd',
    customerServiceEmail: 'contact@apexexpress.com.au',
    address: { street: '10 Park Street', city: 'Sydney', state: 'NSW', zip: '2000', country: 'Australia' }
  },
  {
    companyName: 'Apex Express',
    customerServiceEmail: 'info@apexexpress.com.au',
    address: { street: '10 Park St', city: 'Sydney', state: 'NSW', zip: '2000', country: 'Australia' }
  }
);
assert.strictEqual(tripleMatch.isMatch, true);
assert.strictEqual(tripleMatch.confidence, 'High');
assert.strictEqual(tripleMatch.score, 95);
assert.ok(tripleMatch.matchedCriteria.includes('Company Name'));
assert.ok(tripleMatch.matchedCriteria.includes('Address'));
assert.ok(tripleMatch.matchedCriteria.includes('Email Domain'));

// 6. Company Name Suffix & Substring Variation Match (e.g. MailPlus vs MailPlus Pty. Ltd. - Waterloo)
const variationMatch = evaluateDuplicateScore(
  {
    companyName: 'MailPlus',
    address: { street: '10 George St', city: 'Waterloo', state: 'NSW', zip: '2017', country: 'Australia' }
  },
  {
    companyName: 'MailPlus Pty. Ltd. - Waterloo',
    address: { street: '10 George St', city: 'Waterloo', state: 'NSW', zip: '2017', country: 'Australia' }
  }
);
assert.strictEqual(variationMatch.isMatch, true);
assert.strictEqual(variationMatch.confidence, 'Medium');
assert.strictEqual(variationMatch.score, 70);
assert.ok(variationMatch.matchedCriteria.includes('Company Name'));
assert.ok(variationMatch.matchedCriteria.includes('Address'));

// 7. Company + Domain Match (75% Medium)
const domainMatch = evaluateDuplicateScore(
  { companyName: 'Quantum Freight', customerServiceEmail: 'orders@quantumfreight.com' },
  { companyName: 'Quantum Freight Pty Ltd', customerServiceEmail: 'admin@quantumfreight.com' }
);
assert.strictEqual(domainMatch.isMatch, true);
assert.strictEqual(domainMatch.confidence, 'Medium');
assert.strictEqual(domainMatch.score, 75);

// 8. Shared Multi-Word Brand Prefix Match (e.g. Sisters of Charity Foundation vs Sisters of Charity Australia)
const sharedPrefixMatch = evaluateDuplicateScore(
  { companyName: 'Sisters of Charity Foundation' },
  { companyName: 'Sisters of Charity Australia' }
);
assert.strictEqual(sharedPrefixMatch.isMatch, true);
assert.ok(sharedPrefixMatch.matchedCriteria.includes('Company Name'));

// 9. Single-word prefix should NOT falsely match unrelated companies
const singleWordNoMatch = evaluateDuplicateScore(
  { companyName: 'Sydney Plumbing Services' },
  { companyName: 'Sydney Electrical Services' }
);
assert.strictEqual(singleWordNoMatch.isMatch, false);

// 10. No Match Test
const noMatch = evaluateDuplicateScore(
  { companyName: 'Alpha Logistics', customerServiceEmail: 'info@alpha.com' },
  { companyName: 'Beta Supplies', customerServiceEmail: 'info@beta.com' }
);
assert.strictEqual(noMatch.isMatch, false);
assert.strictEqual(noMatch.confidence, 'None');

console.log('✅ All duplicate-detector tests passed successfully!');

