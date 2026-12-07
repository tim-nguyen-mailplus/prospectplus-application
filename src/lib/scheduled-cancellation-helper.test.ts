import assert from 'node:assert/strict';
import {
  extractCancellationAttachments,
  getScheduledCancellationFinishInfo,
  isScheduledCancellationActive,
} from './scheduled-cancellation-helper';

function runTests() {
  let passed = 0;

  // 1. Active customer with scheduledCancellation (no status: 'Scheduled')
  assert.equal(
    isScheduledCancellationActive({
      id: '900',
      status: 'Signed Customer',
      scheduledCancellation: {
        cancellationDate: '2026-11-30',
        processedAt: '2026-11-17T03:00:00.000Z',
        processedBy: 'Sarah Hart',
      },
    }),
    true
  );
  passed++;

  // 2. Active customer with processedCancellationRecord (Cancelled + trueServiceCancellationDate)
  assert.equal(
    isScheduledCancellationActive(
      { id: '900', status: 'Signed Customer' },
      {
        status: 'Cancelled',
        trueServiceCancellationDate: '2026-11-30',
        processedAt: '2026-11-17T03:00:00.000Z',
      }
    ),
    true
  );
  passed++;

  // 3. Active customer with cancellationProcessedAt + cancellationDate
  assert.equal(
    isScheduledCancellationActive({
      id: '900',
      status: 'Signed Customer',
      cancellationProcessedAt: '2026-11-17T03:00:00.000Z',
      cancellationDate: '2026-11-30',
    }),
    true
  );
  passed++;

  // 4. Normal active customer with no cancellation data
  assert.equal(
    isScheduledCancellationActive({ id: '901', status: 'Signed Customer' }, null),
    false
  );
  passed++;

  // 4b. Saved customer with processedAt & cancellationDate on the Saved request must NOT be active
  assert.equal(
    isScheduledCancellationActive(
      {
        id: '1782694',
        status: 'Won',
        customerStatus: 'Signed',
        cancellationdate: '2026-11-01',
      },
      {
        status: 'Saved',
        cancellationDate: '2026-11-01',
        trueServiceCancellationDate: '2026-11-01',
        processedAt: '2026-10-27T02:00:00.000Z',
        savedDate: '2026-10-27',
      }
    ),
    false
  );
  passed++;

  // 4c. Resold customer whose scfAcceptedAt is newer than the historical cancellation processedAt must NOT be active
  assert.equal(
    isScheduledCancellationActive(
      {
        id: '538783',
        status: 'Signed',
        customerStatus: 'Signed',
        scheduledCancellation: null,
        cancellationDate: '26/3/2026',
        scfAcceptedAt: '2026-11-30T22:47:51.282Z',
      },
      {
        status: 'Cancelled',
        cancellationDate: '26/3/2026',
        processedAt: '2026-07-16T07:36:48.929Z',
      }
    ),
    false
  );
  passed++;

  // 5. Finish date countdown formatting
  const ref = new Date(2026, 10, 17); // Nov 17, 2026
  const future = getScheduledCancellationFinishInfo('2026-11-30', ref);
  assert.equal(future.formattedDate, 'Nov 30, 2026');
  assert.equal(future.daysUntilFinish, 13);
  assert.equal(future.isFinishingToday, false);
  assert.equal(future.isPastDue, false);
  assert.equal(future.countdownLabel, 'in 13 days');

  const tomorrow = getScheduledCancellationFinishInfo('2026-11-18', ref);
  assert.equal(tomorrow.countdownLabel, 'tomorrow');

  const today = getScheduledCancellationFinishInfo('2026-11-17', ref);
  assert.equal(today.isFinishingToday, true);
  assert.equal(today.countdownLabel, 'today');

  const empty = getScheduledCancellationFinishInfo('', ref);
  assert.equal(empty.formattedDate, '');
  assert.equal(empty.daysUntilFinish, null);
  passed++;

  // 6. Attachment extraction & deduplication
  const atts = extractCancellationAttachments(
    {
      attachments: [
        { name: 'Termination Email.pdf', url: 'https://example.com/a.pdf' },
        { name: '', url: 'https://example.com/b.pdf' },
      ],
      attachmentUrls: ['https://example.com/a.pdf', 'https://example.com/c.pdf'],
    },
    {
      attachments: [{ name: 'Duplicate.pdf', url: 'https://example.com/b.pdf' }],
    }
  );
  assert.deepEqual(atts, [
    { name: 'Termination Email.pdf', url: 'https://example.com/a.pdf' },
    { name: 'Attachment 2', url: 'https://example.com/b.pdf' },
    { name: 'Attachment 3', url: 'https://example.com/c.pdf' },
  ]);
  passed++;

  console.log(`All ${passed} scheduled-cancellation-helper test groups passed.`);
}

runTests();
