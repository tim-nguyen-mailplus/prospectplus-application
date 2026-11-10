import { getFirestore } from 'firebase-admin/firestore';
import { adminApp } from '@/lib/firebase-admin';

export interface ExtractTicketsFilter {
  customerAccountNumber?: string;
  customerId?: string;
  customerQuery?: string;
  ticketDateFrom?: string; // YYYY-MM-DD
  ticketDateTo?: string;   // YYYY-MM-DD
  scanDateFrom?: string;   // YYYY-MM-DD
  scanDateTo?: string;     // YYYY-MM-DD
  barcodes?: string[] | string;
  limit?: number;
  includeSubcollections?: boolean;
}

export interface ExtractedTicketNote {
  id: string;
  type: 'root' | 'staff' | 'action';
  author: string;
  date: string;
  content: string;
  actionType?: string;
  status?: string;
}

export interface ExtractedScan {
  date: string;
  rawDate?: string;
  status?: string;
  event?: string;
  location?: string;
  depot?: string;
  operatorId?: string;
  matchesFilter?: boolean;
}

export interface ExtractedTicket {
  ticketId: string;
  ticketNumber: string;
  trackingIdentifier: string;
  connoteNumber?: string;
  status: string;
  priority: string;
  enquiryType: string[];
  customerCompany: string;
  customerAccountNumber: string;
  customerId?: string;
  customerContactName?: string;
  customerEmail?: string;
  customerPhone?: string;
  receiverName?: string;
  receiverCompanyName?: string;
  receiverAddress?: string;
  receiverPhone?: string;
  assignedUser?: string;
  createdAt: string;
  updatedAt?: string;
  issueDescription: string;
  initialNotes: string;
  staffNotes: Array<{ id: string; content: string; author: string; timestamp: string }>;
  actions: Array<{ id: string; action: string; user: string; date: string; status: string; notes: string }>;
  combinedNotes: ExtractedTicketNote[];
  matchingScans: ExtractedScan[];
  allScans: ExtractedScan[];
  latestScan?: ExtractedScan;
}

export interface ExtractResult {
  success: boolean;
  totalTickets: number;
  uniqueBarcodes: number;
  tickets: ExtractedTicket[];
  message?: string;
}

/**
 * Normalizes input barcode list from string or array into trimmed unique strings.
 */
export function parseBarcodeList(input?: string[] | string): string[] {
  if (!input) return [];
  if (Array.isArray(input)) {
    return Array.from(new Set(input.map((s) => String(s).trim()).filter(Boolean)));
  }
  return Array.from(
    new Set(
      String(input)
        .split(/[\r\n,;\t]+/)
        .map((s) => s.trim())
        .filter(Boolean)
    )
  );
}

/**
 * Parses diverse date formats (Firestore Timestamp, ISO, Australian DD/MM/YYYY) into ISO string.
 */
export function parseDateToIso(dateVal: any): string | null {
  if (!dateVal) return null;

  if (typeof dateVal === 'string') {
    const trimmed = dateVal.trim();
    if (!trimmed) return null;

    // Check Australian DD/MM/YYYY or DD/MM/YYYY HH:mm:ss format
    const ausMatch = trimmed.match(
      /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:\s*,\s*|\s+)?(\d{1,2}:\d{2}(?::\d{2})?(?:\s*(?:AM|PM))?)?$/i
    );
    if (ausMatch) {
      const day = parseInt(ausMatch[1], 10);
      const month = parseInt(ausMatch[2], 10) - 1;
      const year = parseInt(ausMatch[3], 10);
      if (ausMatch[4]) {
        const parsed = new Date(`${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')} ${ausMatch[4]}`);
        if (!isNaN(parsed.getTime())) return parsed.toISOString();
      }
      const parsedUtc = new Date(Date.UTC(year, month, day));
      if (!isNaN(parsedUtc.getTime())) return parsedUtc.toISOString();
    }

    const d = new Date(trimmed);
    if (!isNaN(d.getTime())) return d.toISOString();
    return null;
  }

  if (typeof dateVal === 'object') {
    if (typeof dateVal.toDate === 'function') {
      try {
        return dateVal.toDate().toISOString();
      } catch (e) {
        return null;
      }
    }
    if (typeof dateVal.seconds === 'number') {
      return new Date(dateVal.seconds * 1000).toISOString();
    }
    if (typeof dateVal._seconds === 'number') {
      return new Date(dateVal._seconds * 1000).toISOString();
    }
  }

  if (typeof dateVal === 'number') {
    const d = new Date(dateVal);
    if (!isNaN(d.getTime())) return d.toISOString();
  }

  return null;
}

/**
 * Evaluates whether an input date falls within the [fromDateStr, toDateStr] boundary.
 */
export function isDateWithinRange(
  dateVal: any,
  fromDateStr?: string,
  toDateStr?: string
): boolean {
  if (!fromDateStr && !toDateStr) return true;
  const iso = parseDateToIso(dateVal);
  if (!iso) return false;

  const target = new Date(iso).getTime();

  if (fromDateStr) {
    const fromTime = new Date(`${fromDateStr}T00:00:00.000Z`).getTime();
    if (target < fromTime) return false;
  }

  if (toDateStr) {
    const toTime = new Date(`${toDateStr}T23:59:59.999Z`).getTime();
    if (target > toTime) return false;
  }

  return true;
}

/**
 * Normalizes scan events from raw objects.
 */
export function normalizeScans(rawScans: any[] = []): ExtractedScan[] {
  if (!Array.isArray(rawScans)) return [];

  return rawScans
    .map((scan) => {
      const rawDate = scan.date || scan.scan_date || scan.time || scan.timestamp || '';
      const iso = parseDateToIso(rawDate) || '';
      return {
        date: iso,
        rawDate: String(rawDate),
        status: scan.status || scan.event || scan.description || 'Unknown',
        event: scan.event || scan.status || scan.description || '',
        location: scan.location || scan.depot || scan.city || '',
        depot: scan.depot || scan.location || '',
        operatorId: scan.operator_ns_id ? String(scan.operator_ns_id) : undefined,
        matchesFilter: false,
      };
    })
    .filter((s) => s.date || s.rawDate);
}

/**
 * Compiles chronological combined notes from root description, staff notes, and action logs.
 */
export function compileCombinedNotes(
  ticketData: any,
  staffNotes: any[] = [],
  actions: any[] = []
): ExtractedTicketNote[] {
  const notes: ExtractedTicketNote[] = [];
  const createdAtIso = parseDateToIso(ticketData.createdAt) || new Date().toISOString();

  // 1. Root Issue Description
  if (ticketData.description && String(ticketData.description).trim()) {
    notes.push({
      id: `root-desc-${ticketData.id || 'initial'}`,
      type: 'root',
      author: ticketData.customerContactName || ticketData.customerCompany || 'Customer / Intake',
      date: createdAtIso,
      content: String(ticketData.description).trim(),
    });
  }

  // 2. Initial Customer / Intake Notes (if different from description)
  if (
    ticketData.notes &&
    String(ticketData.notes).trim() &&
    String(ticketData.notes).trim() !== String(ticketData.description).trim()
  ) {
    notes.push({
      id: `root-notes-${ticketData.id || 'initial'}`,
      type: 'root',
      author: 'Intake Notes',
      date: createdAtIso,
      content: String(ticketData.notes).trim(),
    });
  }

  // 3. Staff Notes
  staffNotes.forEach((n) => {
    if (!n.content) return;
    notes.push({
      id: `staff-${n.id}`,
      type: 'staff',
      author: n.author || 'Staff',
      date: parseDateToIso(n.timestamp || n.createdAt) || createdAtIso,
      content: String(n.content).trim(),
    });
  });

  // 4. Action Notes
  actions.forEach((a) => {
    const actNotes = a.notes || a.action || '';
    if (!actNotes) return;
    notes.push({
      id: `action-${a.id}`,
      type: 'action',
      author: a.user || 'System',
      date: parseDateToIso(a.date || a.createdAt) || createdAtIso,
      content: String(actNotes).trim(),
      actionType: a.action,
      status: a.status,
    });
  });

  // Sort descending by date (newest first)
  return notes.sort((a, b) => {
    const timeA = new Date(a.date).getTime() || 0;
    const timeB = new Date(b.date).getTime() || 0;
    return timeB - timeA;
  });
}

/**
 * Main core extraction engine.
 * Queries tickets based on customer, ticket date range, or barcodes,
 * applies scan date filtering, resolves subcollections, and aggregates notes.
 */
export async function extractTicketsAndNotes(
  filters: ExtractTicketsFilter,
  userFranchiseeContext?: {
    isFranchisee: boolean;
    franchiseeNames: Set<string>;
    franchiseeIds: Set<string>;
  }
): Promise<ExtractResult> {
  const db = getFirestore(adminApp);
  const ticketsRef = db.collection('tickets');
  const maxLimit = Math.min(Math.max(Number(filters.limit) || 100, 1), 500);

  const barcodeList = parseBarcodeList(filters.barcodes);
  const candidateDocs: FirebaseFirestore.QueryDocumentSnapshot[] = [];
  const seenDocIds = new Set<string>();

  // 1. Direct Barcode Queries (if specific barcodes were provided)
  if (barcodeList.length > 0) {
    // Chunk into batches of 30 for Firestore `in` limitation
    const chunkSize = 30;
    for (let i = 0; i < barcodeList.length; i += chunkSize) {
      const chunk = barcodeList.slice(i, i + chunkSize);

      // Query by trackingIdentifier
      const qTracking = await ticketsRef.where('trackingIdentifier', 'in', chunk).get();
      qTracking.docs.forEach((doc) => {
        if (!seenDocIds.has(doc.id)) {
          seenDocIds.add(doc.id);
          candidateDocs.push(doc);
        }
      });

      // Query by connoteNumber
      const qConnote = await ticketsRef.where('connoteNumber', 'in', chunk).get();
      qConnote.docs.forEach((doc) => {
        if (!seenDocIds.has(doc.id)) {
          seenDocIds.add(doc.id);
          candidateDocs.push(doc);
        }
      });
    }
  } else {
    // 2. Query by Customer or Ticket Date
    let baseQuery: FirebaseFirestore.Query = ticketsRef;

    if (filters.customerAccountNumber) {
      baseQuery = baseQuery.where('customerAccountNumber', '==', filters.customerAccountNumber.trim());
    } else if (filters.customerId) {
      baseQuery = baseQuery.where('customerId', '==', filters.customerId.trim());
    }

    if (filters.ticketDateFrom) {
      const fromIso = `${filters.ticketDateFrom}T00:00:00.000Z`;
      baseQuery = baseQuery.where('createdAt', '>=', fromIso);
    }

    // Limit initial query fetch
    baseQuery = baseQuery.orderBy('createdAt', 'desc').limit(maxLimit);

    const snapshot = await baseQuery.get();
    snapshot.docs.forEach((doc) => {
      if (!seenDocIds.has(doc.id)) {
        seenDocIds.add(doc.id);
        candidateDocs.push(doc);
      }
    });

    // If query by customer company name search (fuzzy/partial match)
    if (filters.customerQuery && candidateDocs.length === 0 && !filters.customerAccountNumber) {
      const qLower = filters.customerQuery.trim().toLowerCase();
      // Fetch latest 300 tickets to filter in-memory if no direct index match
      const fallbackSnap = await ticketsRef.orderBy('createdAt', 'desc').limit(300).get();
      fallbackSnap.docs.forEach((doc) => {
        const d = doc.data();
        const companyName = String(d.customerCompany || d.companyName || '').toLowerCase();
        if (companyName.includes(qLower) && !seenDocIds.has(doc.id)) {
          seenDocIds.add(doc.id);
          candidateDocs.push(doc);
        }
      });
    }
  }

  // 3. Post-Filter Candidates in Memory (Ticket Date To, Franchisee Restrictions, Scan Dates)
  const filteredCandidates: { doc: FirebaseFirestore.QueryDocumentSnapshot; data: any; matchingScans: ExtractedScan[]; allScans: ExtractedScan[] }[] = [];

  for (const doc of candidateDocs) {
    const data = doc.data();

    // Franchisee authorization check (if user is restricted to a franchise)
    if (userFranchiseeContext?.isFranchisee) {
      const tFran = String(data.franchisee || data.franchiseeName || '').trim().toLowerCase();
      const tFranId = String(data.franchiseeId || data.franchisee_id || '').trim().toLowerCase();
      const match =
        (tFran && (userFranchiseeContext.franchiseeNames.has(tFran) || userFranchiseeContext.franchiseeIds.has(tFran))) ||
        (tFranId && (userFranchiseeContext.franchiseeIds.has(tFranId) || userFranchiseeContext.franchiseeNames.has(tFranId)));
      if (!match) continue;
    }

    // Customer query filter (if passed and candidate wasn't pre-filtered)
    if (filters.customerQuery) {
      const qLower = filters.customerQuery.trim().toLowerCase();
      const companyName = String(data.customerCompany || data.companyName || '').toLowerCase();
      const accNum = String(data.customerAccountNumber || '').toLowerCase();
      if (!companyName.includes(qLower) && !accNum.includes(qLower)) {
        continue;
      }
    }

    // Ticket Date Range Check
    if (filters.ticketDateFrom || filters.ticketDateTo) {
      const createdAt = data.createdAt;
      if (!isDateWithinRange(createdAt, filters.ticketDateFrom, filters.ticketDateTo)) {
        continue;
      }
    }

    // Barcode Scan Date Check
    let rawScans = Array.isArray(data.enrichedScans) ? data.enrichedScans : [];
    
    // If enrichedScans is empty on ticket, attempt fallback lookup in packages collection
    if (rawScans.length === 0 && data.trackingIdentifier) {
      try {
        const pkgSnap = await db.collection('packages').where('code', '==', data.trackingIdentifier).limit(1).get();
        if (!pkgSnap.empty) {
          rawScans = pkgSnap.docs[0].data().scans || [];
        }
      } catch (err) {
        // Non-critical fallback
      }
    }

    const allScans = normalizeScans(rawScans);
    let matchingScans: ExtractedScan[] = [];

    if (filters.scanDateFrom || filters.scanDateTo) {
      matchingScans = allScans.filter((scan) =>
        isDateWithinRange(scan.date || scan.rawDate, filters.scanDateFrom, filters.scanDateTo)
      );

      // If scan date filter is active and this ticket has NO scans matching that range, exclude ticket
      if (matchingScans.length === 0) {
        continue;
      }

      // Mark matched scans
      matchingScans.forEach((s) => (s.matchesFilter = true));
    } else {
      matchingScans = allScans;
    }

    filteredCandidates.push({ doc, data, matchingScans, allScans });
    if (filteredCandidates.length >= maxLimit) break;
  }

  // 4. Batched Parallel Resolution of Subcollections (staffNotes & actions)
  const includeSub = filters.includeSubcollections !== false;
  const concurrency = 15;
  const extractedTickets: ExtractedTicket[] = [];

  for (let i = 0; i < filteredCandidates.length; i += concurrency) {
    const chunk = filteredCandidates.slice(i, i + concurrency);
    const subResults = await Promise.all(
      chunk.map(async ({ doc, data, matchingScans, allScans }) => {
        let staffNotes: any[] = [];
        let actions: any[] = [];

        if (includeSub) {
          try {
            const [staffNotesSnap, actionsSnap] = await Promise.all([
              doc.ref.collection('staffNotes').orderBy('timestamp', 'desc').get().catch(() => null),
              doc.ref.collection('actions').orderBy('date', 'desc').get().catch(() => null),
            ]);

            if (staffNotesSnap) {
              staffNotes = staffNotesSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
            }
            if (actionsSnap) {
              actions = actionsSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
            }
          } catch (err) {
            console.error(`Error loading subcollections for ticket ${doc.id}:`, err);
          }
        }

        const combinedNotes = compileCombinedNotes(data, staffNotes, actions);

        const rawEnquiry = data.enquiryType;
        const enquiryType = Array.isArray(rawEnquiry)
          ? rawEnquiry
          : rawEnquiry
          ? [String(rawEnquiry)]
          : [];

        const latestScan = allScans.length > 0 ? allScans[allScans.length - 1] : undefined;

        const ticket: ExtractedTicket = {
          ticketId: doc.id,
          ticketNumber: String(data.ticketNumber || doc.id),
          trackingIdentifier: String(data.trackingIdentifier || data.trackingCode || data.barcode || 'N/A'),
          connoteNumber: data.connoteNumber ? String(data.connoteNumber) : undefined,
          status: String(data.status || 'Open'),
          priority: String(data.priority || 'Standard'),
          enquiryType,
          customerCompany: String(data.customerCompany || data.companyName || 'Unknown'),
          customerAccountNumber: String(data.customerAccountNumber || ''),
          customerId: data.customerId || data.companyId || undefined,
          customerContactName: data.customerContactName || data.enquirerName || undefined,
          customerEmail: data.customerEmail || data.enquirerEmail || undefined,
          customerPhone: data.customerPhone || data.enquirerPhone || undefined,
          receiverName: data.receiverName || undefined,
          receiverCompanyName: data.receiverCompanyName || undefined,
          receiverAddress: data.receiverAddress || undefined,
          receiverPhone: data.receiverPhone || undefined,
          assignedUser: data.assignedUser || undefined,
          createdAt: parseDateToIso(data.createdAt) || new Date().toISOString(),
          updatedAt: parseDateToIso(data.updatedAt) || undefined,
          issueDescription: String(data.description || ''),
          initialNotes: String(data.notes || ''),
          staffNotes: staffNotes.map((n) => ({
            id: n.id,
            content: String(n.content || ''),
            author: String(n.author || 'Staff'),
            timestamp: parseDateToIso(n.timestamp || n.createdAt) || '',
          })),
          actions: actions.map((a) => ({
            id: a.id,
            action: String(a.action || ''),
            user: String(a.user || 'System'),
            date: parseDateToIso(a.date || a.createdAt) || '',
            status: String(a.status || 'Pending'),
            notes: String(a.notes || ''),
          })),
          combinedNotes,
          matchingScans,
          allScans,
          latestScan,
        };

        return ticket;
      })
    );

    extractedTickets.push(...subResults);
  }

  const uniqueBarcodes = new Set(
    extractedTickets.map((t) => t.trackingIdentifier).filter((b) => b && b !== 'N/A')
  ).size;

  return {
    success: true,
    totalTickets: extractedTickets.length,
    uniqueBarcodes,
    tickets: extractedTickets,
  };
}

/**
 * Escapes a string field for safe RFC-4180 CSV representation.
 */
function escapeCsvCell(val: any): string {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Converts extracted tickets and notes into an audit-ready CSV spreadsheet.
 */
export function convertExtractedTicketsToCsv(tickets: ExtractedTicket[]): string {
  const headers = [
    'Barcode / Tracking ID',
    'Connote Number',
    'Ticket Number',
    'Status',
    'Priority',
    'Enquiry Types',
    'Customer Company',
    'Customer Account Number',
    'Customer Contact',
    'Receiver Name',
    'Receiver Address',
    'Ticket Created Date',
    'Assigned Agent',
    'Latest Scan Date',
    'Latest Scan Event',
    'Latest Scan Location',
    'Matching Scans Count',
    'Initial Issue Description',
    'Staff Notes Count',
    'Staff Notes Aggregated',
    'Action Items Count',
    'Action Notes Aggregated',
    'Complete Notes History',
  ];

  const rows = tickets.map((t) => {
    // Format Staff Notes
    const staffNotesStr = t.staffNotes
      .map(
        (n, idx) =>
          `[${idx + 1}] (${n.timestamp ? n.timestamp.split('T')[0] : 'N/A'}) ${n.author}: ${n.content}`
      )
      .join('\n');

    // Format Action Notes
    const actionsStr = t.actions
      .map(
        (a, idx) =>
          `[${idx + 1}] (${a.date ? a.date.split('T')[0] : 'N/A'}) [${a.action}] [${a.status}] by ${a.user}: ${a.notes}`
      )
      .join('\n');

    // Format Combined Notes History
    const combinedStr = t.combinedNotes
      .map(
        (cn, idx) =>
          `[${idx + 1}] [${cn.type.toUpperCase()}] (${cn.date ? cn.date.split('T')[0] : 'N/A'}) ${cn.author}: ${cn.content}`
      )
      .join('\n');

    return [
      escapeCsvCell(t.trackingIdentifier),
      escapeCsvCell(t.connoteNumber || ''),
      escapeCsvCell(t.ticketNumber),
      escapeCsvCell(t.status),
      escapeCsvCell(t.priority),
      escapeCsvCell(t.enquiryType.join(', ')),
      escapeCsvCell(t.customerCompany),
      escapeCsvCell(t.customerAccountNumber),
      escapeCsvCell(t.customerContactName || ''),
      escapeCsvCell(t.receiverName || ''),
      escapeCsvCell(t.receiverAddress || ''),
      escapeCsvCell(t.createdAt ? t.createdAt.split('T')[0] : ''),
      escapeCsvCell(t.assignedUser || 'Unassigned'),
      escapeCsvCell(t.latestScan?.date ? t.latestScan.date.split('T')[0] : ''),
      escapeCsvCell(t.latestScan?.event || t.latestScan?.status || ''),
      escapeCsvCell(t.latestScan?.location || ''),
      escapeCsvCell(t.matchingScans.length),
      escapeCsvCell(t.issueDescription),
      escapeCsvCell(t.staffNotes.length),
      escapeCsvCell(staffNotesStr),
      escapeCsvCell(t.actions.length),
      escapeCsvCell(actionsStr),
      escapeCsvCell(combinedStr),
    ].join(',');
  });

  return [headers.map((h) => `"${h}"`).join(','), ...rows].join('\r\n');
}
