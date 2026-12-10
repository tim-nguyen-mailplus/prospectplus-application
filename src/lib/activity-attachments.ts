import type { Activity } from '@/lib/types';

export interface ActivityAttachment {
  name: string;
  url: string;
  contentType?: string;
  size?: number;
  uploadedAt?: string;
}

export interface CsRequestAttachmentSource {
  id?: string;
  requestType?: string;
  requestedDate?: string;
  createdAt?: unknown;
  notes?: string;
  attachments?: ActivityAttachment[];
}

function toTimestampMs(raw: unknown): number | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    const t = raw.getTime();
    return Number.isNaN(t) ? null : t;
  }
  if (typeof raw === 'object' && raw !== null) {
    const obj = raw as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof obj.toDate === 'function') {
      const t = obj.toDate().getTime();
      return Number.isNaN(t) ? null : t;
    }
    const secs = typeof obj.seconds === 'number' ? obj.seconds : obj._seconds;
    if (typeof secs === 'number') {
      return secs * 1000;
    }
  }
  if (typeof raw === 'string' || typeof raw === 'number') {
    const t = new Date(raw).getTime();
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

function sanitizeAttachments(raw: unknown): ActivityAttachment[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const valid: ActivityAttachment[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const att = item as Record<string, unknown>;
    const url = typeof att.url === 'string' ? att.url.trim() : '';
    if (!url) continue;
    const name = typeof att.name === 'string' && att.name.trim() ? att.name.trim() : 'Attachment';
    const key = `${url}::${name}`;
    if (seen.has(key)) continue;
    seen.add(key);
    valid.push({
      name,
      url,
      contentType: typeof att.contentType === 'string' ? att.contentType : undefined,
      size: typeof att.size === 'number' ? att.size : undefined,
      uploadedAt: typeof att.uploadedAt === 'string' ? att.uploadedAt : undefined,
    });
  }
  return valid;
}

/**
 * Resolves clickable attachments for an Activity Log entry.
 * Uses direct `activity.attachments` first, then `csRequestId`, and finally
 * matches historical Service Portal activity notes against `csRequests` or lead/company attachments.
 */
export function resolveActivityAttachments(
  activity: Activity,
  csRequests?: CsRequestAttachmentSource[],
  leadAttachments?: unknown
): ActivityAttachment[] {
  const direct = sanitizeAttachments(activity.attachments);
  if (direct.length > 0) return direct;

  const requests = Array.isArray(csRequests) ? csRequests : [];
  if (activity.csRequestId) {
    const matchedById = requests.find((r) => r.id === activity.csRequestId);
    const byIdAtts = sanitizeAttachments(matchedById?.attachments);
    if (byIdAtts.length > 0) return byIdAtts;
  }

  const notes = String(activity.notes || '');
  const attachLineMatch = notes.match(/Attachments\s*\(\d+\)\s*:\s*([^\n]+)/i);
  const mentionsServicePortal =
    /received via Service Portal/i.test(notes) || Boolean(attachLineMatch);

  if (!mentionsServicePortal) return [];

  const attachLine = attachLineMatch ? attachLineMatch[1].toLowerCase() : '';
  const activityMs = toTimestampMs(activity.date);

  const requestsWithAtts = requests
    .map((req) => ({ req, atts: sanitizeAttachments(req.attachments) }))
    .filter(({ atts }) => atts.length > 0);

  if (requestsWithAtts.length > 0) {
    // 1. Prefer a request whose timestamp is within 5 minutes AND whose attachment names appear in the notes
    if (activityMs !== null) {
      const fiveMinutesMs = 5 * 60 * 1000;
      const closeMatch = requestsWithAtts.find(({ req, atts }) => {
        const reqMs = toTimestampMs(req.requestedDate) ?? toTimestampMs(req.createdAt);
        if (reqMs === null || Math.abs(reqMs - activityMs) > fiveMinutesMs) return false;
        if (!attachLine) return true;
        return atts.some((a) => attachLine.includes(a.name.toLowerCase()));
      });
      if (closeMatch) return closeMatch.atts;
    }

    // 2. Fall back to matching attachment names mentioned in the activity note
    if (attachLine) {
      const nameMatch = requestsWithAtts.find(({ atts }) =>
        atts.some((a) => attachLine.includes(a.name.toLowerCase()))
      );
      if (nameMatch) return nameMatch.atts;
    }
  }

  // 3. Final fallback: match against attachments stored on the lead/company document itself
  if (attachLine) {
    const docAtts = sanitizeAttachments(leadAttachments);
    const matchedDocAtts = docAtts.filter((a) =>
      attachLine.includes(a.name.toLowerCase())
    );
    if (matchedDocAtts.length > 0) return matchedDocAtts;
  }

  return [];
}
