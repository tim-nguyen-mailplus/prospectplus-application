export interface ScheduledCancellationFinishInfo {
  formattedDate: string;
  daysUntilFinish: number | null;
  isFinishingToday: boolean;
  isPastDue: boolean;
  countdownLabel: string;
}

export const CLEAR_CANCELLATION_FIELDS: Record<string, null | boolean> = {
  cancellationRequested: false,
  cancellationReminderSent: false,
  scheduledCancellation: null,
  cancellationDate: null,
  cancellationdate: null,
  trueServiceCancellationDate: null,
  cancellationProcessedAt: null,
  cancellationProcessedBy: null,
  serviceCancelledOnDate: null,
  serviceCancelledBy: null,
  cancellationTheme: null,
  cancellationThemeId: null,
  cancellationCategory: null,
  cancellationWhy: null,
  cancellationWhyId: null,
  cancellationReason: null,
  cancellationReasonId: null,
  cancellationType: null,
  cancellationNotes: null,
  statusReason: null,
};

const NON_CANCELLED_REQUEST_STATUSES = new Set([
  'Saved',
  'Withdrawn',
  'Rejected',
  'Resold',
  'Superseded',
  'Pending',
  'In Progress',
  'Save Stage',
]);

function parseTimestampMs(input: unknown): number {
  if (!input) return 0;
  if (input instanceof Date) {
    const t = input.getTime();
    return Number.isNaN(t) ? 0 : t;
  }
  if (typeof input === 'object' && input !== null) {
    if (typeof (input as any).toDate === 'function') {
      const d = (input as any).toDate();
      return d instanceof Date && !Number.isNaN(d.getTime()) ? d.getTime() : 0;
    }
    if (typeof (input as any)._seconds === 'number') {
      return (input as any)._seconds * 1000;
    }
    if (typeof (input as any).seconds === 'number') {
      return (input as any).seconds * 1000;
    }
  }
  const parsed = new Date(String(input)).getTime();
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Returns true if an active (non-Lost) customer/lead has a processed,
 * future-dated / scheduled cancellation recorded on the company/lead document
 * or in its processed CS/cancellation request record.
 */
export function isScheduledCancellationActive(
  record: Record<string, any> | null | undefined,
  processedCancellationRecord?: Record<string, any> | null
): boolean {
  if (!record) return false;

  const sched = record.scheduledCancellation;
  if (
    sched &&
    typeof sched === 'object' &&
    Boolean(sched.cancellationDate || sched.effectiveDate || sched.processedAt || sched.status === 'Scheduled')
  ) {
    return true;
  }

  const scfAcceptedMs = parseTimestampMs(record.scfAcceptedAt);

  const proc = processedCancellationRecord;
  const procStatus = proc && typeof proc === 'object' ? String(proc.status || '').trim() : '';
  if (
    procStatus === 'Saved' ||
    procStatus === 'Withdrawn' ||
    procStatus === 'Rejected' ||
    procStatus === 'Resold' ||
    procStatus === 'Superseded'
  ) {
    return false;
  }

  if (proc && typeof proc === 'object' && !NON_CANCELLED_REQUEST_STATUSES.has(procStatus)) {
    const procProcessedMs = parseTimestampMs(
      proc.processedAt || proc.cancelledAt || proc.updatedAt || proc.createdAt
    );
    // If the customer accepted a new SCF/Resell after the cancellation was processed,
    // the historical cancellation record is superseded.
    if (scfAcceptedMs > 0 && procProcessedMs > 0 && scfAcceptedMs > procProcessedMs) {
      return false;
    }

    const isProcessed =
      procStatus === 'Cancelled' ||
      procStatus === 'Completed' ||
      Boolean(proc.processedAt || proc.cancelledAt || proc.serviceCancelledOnDate);
    const hasStopDate = Boolean(
      proc.trueServiceCancellationDate ||
        proc.cancellationDate ||
        record.cancellationDate ||
        record.cancellationdate
    );
    if (isProcessed && hasStopDate) {
      return true;
    }
  }

  if (record.cancellationProcessedAt && (record.cancellationDate || record.cancellationdate)) {
    const recordProcessedMs = parseTimestampMs(record.cancellationProcessedAt);
    if (scfAcceptedMs > 0 && recordProcessedMs > 0 && scfAcceptedMs > recordProcessedMs) {
      return false;
    }
    return true;
  }

  return false;
}

const MONTH_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function parseCalendarDate(input: unknown): Date | null {
  if (!input) return null;

  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) return null;
    return new Date(input.getFullYear(), input.getMonth(), input.getDate());
  }

  if (typeof input === 'object' && input !== null && typeof (input as any).toDate === 'function') {
    const d = (input as any).toDate();
    if (d instanceof Date && !Number.isNaN(d.getTime())) {
      return new Date(d.getFullYear(), d.getMonth(), d.getDate());
    }
  }

  const raw = String(input).trim();
  if (!raw) return null;

  const ymdMatch = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]) - 1;
    const day = Number(ymdMatch[3]);
    const d = new Date(year, month, day);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const dmyMatch = raw.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    const year = Number(dmyMatch[3]);
    const d = new Date(year, month, day);
    if (!Number.isNaN(d.getTime())) return d;
  }

  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export interface CancellationAttachmentItem {
  name: string;
  url: string;
}

/**
 * Extracts and deduplicates uploaded supporting attachments from a processed/scheduled
 * cancellation record, scheduledCancellation object, or parent lead/company document.
 */
export function extractCancellationAttachments(
  ...sources: Array<Record<string, any> | null | undefined>
): CancellationAttachmentItem[] {
  const result: CancellationAttachmentItem[] = [];
  const seenUrls = new Set<string>();

  for (const src of sources) {
    if (!src || typeof src !== 'object') continue;

    if (Array.isArray(src.attachments)) {
      for (const att of src.attachments) {
        const url = String(att?.url || '').trim();
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        result.push({
          name: String(att?.name || '').trim() || `Attachment ${result.length + 1}`,
          url,
        });
      }
    }

    if (Array.isArray(src.attachmentUrls)) {
      for (const rawUrl of src.attachmentUrls) {
        const url = String(rawUrl || '').trim();
        if (!url || seenUrls.has(url)) continue;
        seenUrls.add(url);
        result.push({
          name: `Attachment ${result.length + 1}`,
          url,
        });
      }
    }
  }

  return result;
}

/**
 * Computes human-readable finishing-up date and day countdown for a scheduled cancellation.
 */
export function getScheduledCancellationFinishInfo(
  cancellationDateInput: unknown,
  referenceDate: Date = new Date()
): ScheduledCancellationFinishInfo {
  const target = parseCalendarDate(cancellationDateInput);
  if (!target) {
    return {
      formattedDate: '',
      daysUntilFinish: null,
      isFinishingToday: false,
      isPastDue: false,
      countdownLabel: '',
    };
  }

  const today = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const msPerDay = 24 * 60 * 60 * 1000;
  const daysUntilFinish = Math.round((target.getTime() - today.getTime()) / msPerDay);

  const formattedDate = `${MONTH_SHORT[target.getMonth()]} ${target.getDate()}, ${target.getFullYear()}`;
  const isFinishingToday = daysUntilFinish === 0;
  const isPastDue = daysUntilFinish < 0;

  let countdownLabel = '';
  if (daysUntilFinish === 0) {
    countdownLabel = 'today';
  } else if (daysUntilFinish === 1) {
    countdownLabel = 'tomorrow';
  } else if (daysUntilFinish > 1) {
    countdownLabel = `in ${daysUntilFinish} days`;
  } else if (daysUntilFinish === -1) {
    countdownLabel = '1 day ago';
  } else {
    countdownLabel = `${Math.abs(daysUntilFinish)} days ago`;
  }

  return {
    formattedDate,
    daysUntilFinish,
    isFinishingToday,
    isPastDue,
    countdownLabel,
  };
}
