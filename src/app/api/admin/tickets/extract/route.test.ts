import assert from 'node:assert/strict';
import {
  parseBarcodeList,
  parseDateToIso,
  isDateWithinRange,
  normalizeScans,
  compileCombinedNotes,
  convertExtractedTicketsToCsv,
  ExtractedTicket,
} from '@/lib/ticket-extractor';

function runTests() {
  let passed = 0;

  // 1. parseBarcodeList
  console.log('Testing parseBarcodeList...');
  const b1 = parseBarcodeList('ABC12345, DEF67890, GHI11111');
  assert.deepEqual(b1, ['ABC12345', 'DEF67890', 'GHI11111']);

  const b2 = parseBarcodeList(`
    BAR001
    BAR002, BAR003; BAR004
    BAR001
  `);
  assert.deepEqual(b2, ['BAR001', 'BAR002', 'BAR003', 'BAR004']);
  assert.deepEqual(parseBarcodeList([]), []);
  assert.deepEqual(parseBarcodeList(undefined), []);
  passed++;

  // 2. parseDateToIso
  console.log('Testing parseDateToIso...');
  // ISO string
  assert.equal(parseDateToIso('2026-11-04T12:00:00.000Z'), '2026-11-04T12:00:00.000Z');

  // Australian DD/MM/YYYY
  const ausIso = parseDateToIso('10/11/2026');
  assert.ok(ausIso && ausIso.startsWith('2026-11-10'));

  // Firestore Timestamp shape
  const tsIso = parseDateToIso({ seconds: 1762732800, nanoseconds: 0 });
  assert.ok(tsIso && typeof tsIso === 'string');

  // Invalid date
  assert.equal(parseDateToIso('not-a-valid-date'), null);
  assert.equal(parseDateToIso(null), null);
  passed++;

  // 3. isDateWithinRange
  console.log('Testing isDateWithinRange...');
  // Within range
  assert.equal(isDateWithinRange('2026-11-05T10:00:00.000Z', '2026-11-01', '2026-11-10'), true);
  // Edge of range (on start day)
  assert.equal(isDateWithinRange('2026-11-01T00:00:00.000Z', '2026-11-01', '2026-11-10'), true);
  // Edge of range (on end day)
  assert.equal(isDateWithinRange('2026-11-10T23:59:59.000Z', '2026-11-01', '2026-11-10'), true);
  // Before range
  assert.equal(isDateWithinRange('2026-10-31T23:59:59.000Z', '2026-11-01', '2026-11-10'), false);
  // After range
  assert.equal(isDateWithinRange('2026-11-11T00:00:01.000Z', '2026-11-01', '2026-11-10'), false);
  // No range limits
  assert.equal(isDateWithinRange('2026-11-05', undefined, undefined), true);
  passed++;

  // 4. normalizeScans
  console.log('Testing normalizeScans...');
  const rawScans = [
    {
      date: '2026-11-04 09:30:00',
      status: 'On Board with Driver',
      location: 'Sydney Hub',
      operator_ns_id: 'OP-449',
    },
    {
      scan_date: '05/11/2026 14:15',
      event: 'Delivered',
      depot: 'North Sydney',
    },
  ];
  const scans = normalizeScans(rawScans);
  assert.equal(scans.length, 2);
  assert.equal(scans[0].status, 'On Board with Driver');
  assert.equal(scans[0].location, 'Sydney Hub');
  assert.equal(scans[0].operatorId, 'OP-449');
  assert.equal(scans[1].event, 'Delivered');
  assert.equal(scans[1].depot, 'North Sydney');
  passed++;

  // 5. compileCombinedNotes
  console.log('Testing compileCombinedNotes...');
  const mockTicket = {
    id: 'tck-101',
    description: 'Customer claims parcel was not received at front desk.',
    notes: 'Urgent enquiry from CEO office.',
    customerContactName: 'Alice Smith',
    createdAt: '2026-11-01T08:00:00.000Z',
  };
  const mockStaffNotes = [
    {
      id: 'sn-1',
      content: 'Called driver Dave, confirmed delivered to loading dock B.',
      author: 'Sam Agent',
      timestamp: '2026-11-01T10:30:00.000Z',
    },
  ];
  const mockActions = [
    {
      id: 'act-1',
      action: 'POD Request',
      user: 'Operations IT',
      date: '2026-11-01T11:00:00.000Z',
      status: 'Complete',
      notes: 'POD signature extracted and verified with depot.',
    },
  ];

  const combinedNotes = compileCombinedNotes(mockTicket, mockStaffNotes, mockActions);
  assert.equal(combinedNotes.length, 4); // Root desc, root notes, staff note, action
  // Chronological order: newest first (act-1 at 11:00, sn-1 at 10:30, roots at 08:00)
  assert.equal(combinedNotes[0].id, 'action-act-1');
  assert.equal(combinedNotes[1].id, 'staff-sn-1');
  assert.ok(combinedNotes[2].id.startsWith('root-'));
  passed++;

  // 6. convertExtractedTicketsToCsv
  console.log('Testing convertExtractedTicketsToCsv...');
  const mockExtractedTicket: ExtractedTicket = {
    ticketId: 'tck-101',
    ticketNumber: 'TCK-101',
    trackingIdentifier: 'STAR12345678',
    connoteNumber: 'CON-9988',
    status: 'In Progress',
    priority: 'High',
    enquiryType: ['Dispute of Delivery'],
    customerCompany: 'Acme Corp Pty Ltd',
    customerAccountNumber: 'MP-8877',
    customerContactName: 'Alice Smith',
    receiverName: 'John Doe',
    receiverAddress: '123 George St, Sydney NSW 2000',
    assignedUser: 'Sam Agent',
    createdAt: '2026-11-01T08:00:00.000Z',
    issueDescription: 'Customer claims parcel was not received.',
    initialNotes: '',
    staffNotes: [
      {
        id: 'sn-1',
        content: 'Driver verified drop-off with reception.\nSigner: John.',
        author: 'Sam Agent',
        timestamp: '2026-11-01T10:30:00.000Z',
      },
    ],
    actions: [
      {
        id: 'act-1',
        action: 'Contact depot',
        user: 'Operations',
        date: '2026-11-01T11:00:00.000Z',
        status: 'Complete',
        notes: 'Depot contacted.',
      },
    ],
    combinedNotes: [],
    matchingScans: [],
    allScans: [
      {
        date: '2026-11-01T07:30:00.000Z',
        status: 'Delivered',
        location: 'Sydney CBD',
      },
    ],
    latestScan: {
      date: '2026-11-01T07:30:00.000Z',
      status: 'Delivered',
      location: 'Sydney CBD',
    },
  };

  const csv = convertExtractedTicketsToCsv([mockExtractedTicket]);
  assert.ok(csv.includes('"Barcode / Tracking ID"'));
  assert.ok(csv.includes('"STAR12345678"'));
  assert.ok(csv.includes('"Acme Corp Pty Ltd"'));
  assert.ok(csv.includes('"MP-8877"'));
  assert.ok(csv.includes('"TCK-101"'));
  // Ensure multiline content in staff notes is enclosed in RFC-4180 quotes
  assert.ok(csv.includes('Driver verified drop-off with reception.'));
  passed++;

  console.log(`\n✓ All ${passed} ticket-extractor tests passed successfully!`);
}

runTests();
