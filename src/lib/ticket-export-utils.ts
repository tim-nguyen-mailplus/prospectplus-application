import { ExtractedTicket } from './ticket-extractor';

/**
 * Escapes a string field for safe RFC-4180 CSV representation.
 */
export function escapeCsvCell(val: any): string {
  if (val === null || val === undefined) return '""';
  const str = String(val).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  return `"${str.replace(/"/g, '""')}"`;
}

/**
 * Converts an array of extracted tickets and their complete notes into an audit-ready CSV spreadsheet.
 * Guarantees that all tickets passed to it (across all pages) are converted without truncation.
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
    const staffNotesStr = (t.staffNotes || [])
      .map(
        (n, idx) =>
          `[${idx + 1}] (${n.timestamp ? n.timestamp.split('T')[0] : 'N/A'}) ${n.author}: ${n.content}`
      )
      .join('\n');

    // Format Action Notes
    const actionsStr = (t.actions || [])
      .map(
        (a, idx) =>
          `[${idx + 1}] (${a.date ? a.date.split('T')[0] : 'N/A'}) [${a.action}] [${a.status}] by ${a.user}: ${a.notes}`
      )
      .join('\n');

    // Format Combined Notes History
    const combinedStr = (t.combinedNotes || [])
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
      escapeCsvCell(Array.isArray(t.enquiryType) ? t.enquiryType.join(', ') : t.enquiryType || ''),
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
      escapeCsvCell(t.matchingScans ? t.matchingScans.length : 0),
      escapeCsvCell(t.issueDescription || ''),
      escapeCsvCell(t.staffNotes ? t.staffNotes.length : 0),
      escapeCsvCell(staffNotesStr),
      escapeCsvCell(t.actions ? t.actions.length : 0),
      escapeCsvCell(actionsStr),
      escapeCsvCell(combinedStr),
    ].join(',');
  });

  return [headers.map((h) => `"${h}"`).join(','), ...rows].join('\r\n');
}

/**
 * Triggers a direct browser file download for a generated string payload.
 */
export function triggerBrowserDownload(
  content: string,
  filename: string,
  mimeType: string = 'text/csv;charset=utf-8;'
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  URL.revokeObjectURL(url);
  document.body.removeChild(a);
}

