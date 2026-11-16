import assert from 'node:assert/strict';
import {
  parseTranscriptUtterances,
  formatTranscriptAsText,
  escapeCsvCell,
  buildTranscriptsCsv,
  buildTranscriptsTxt,
} from './transcript-export';

// 1. parseTranscriptUtterances handles JSON array, { utterances }, and plain text fallback
const jsonArray = JSON.stringify([
  { participant_type: 'internal', user_id: '101', text: 'Hello there' },
  { participant_type: 'external', text: 'Hi, calling about MailPlus' },
]);
assert.equal(parseTranscriptUtterances(jsonArray).length, 2);

const wrappedObj = JSON.stringify({
  utterances: [{ speaker: 'Agent', text: 'Test line' }],
});
assert.equal(parseTranscriptUtterances(wrappedObj).length, 1);
assert.equal(parseTranscriptUtterances('plain text transcript').length, 0);

// 2. formatTranscriptAsText resolves userMap & leadName
const userMap = new Map<string, string>([['101', 'Jane Doe']]);
const formatted = formatTranscriptAsText(jsonArray, {
  userMap,
  leadName: 'Acme Pty Ltd',
});
assert.equal(
  formatted,
  'Jane Doe: Hello there\nAcme Pty Ltd: Hi, calling about MailPlus'
);
assert.equal(formatTranscriptAsText('raw string fallback'), 'raw string fallback');

// 3. escapeCsvCell handles commas, quotes, newlines
assert.equal(escapeCsvCell('simple'), 'simple');
assert.equal(escapeCsvCell('a,b'), '"a,b"');
assert.equal(escapeCsvCell('say "hi"'), '"say ""hi"""');
assert.equal(escapeCsvCell('line1\nline2'), '"line1\nline2"');

// 4. buildTranscriptsCsv & buildTranscriptsTxt produce expected output
const items = [
  {
    leadName: 'Acme, Inc.',
    callId: '998877',
    phoneNumber: '+61400000000',
    user: 'Jane Doe',
    accountManager: 'Bob Smith',
    date: '2026-11-16T05:00:00.000Z',
    duration: '120s',
    content: jsonArray,
    summary: 'Discussed pricing',
  },
];

const csv = buildTranscriptsCsv(items, userMap);
assert.ok(csv.startsWith('Lead Name,Call ID,Phone Number,User,Account Manager,Date,Time,Duration,Transcript,AI Summary\n'));
assert.ok(csv.includes('"Acme, Inc."'));
assert.ok(csv.includes('998877'));
assert.ok(csv.includes('Discussed pricing'));

const txt = buildTranscriptsTxt(items, userMap);
assert.ok(txt.includes('Lead: Acme, Inc.'));
assert.ok(txt.includes('Call ID: 998877'));
assert.ok(txt.includes('Jane Doe: Hello there'));
assert.ok(txt.includes('[AI Summary]\nDiscussed pricing'));

console.log('All transcript-export tests passed!');
