export interface TranscriptUtterance {
  speaker?: string;
  text: string;
  participant_type?: 'internal' | 'external' | string;
  user_id?: string;
}

export interface ExportableTranscriptItem {
  leadName?: string;
  callId?: string;
  phoneNumber?: string;
  user?: string;
  accountManager?: string;
  date?: string;
  duration?: string;
  content: string;
  summary?: string;
  author?: string;
}

/**
 * Parses stored transcript content (JSON array, `{ utterances: [...] }`, or plain text)
 * into a normalized list of utterances.
 */
export function parseTranscriptUtterances(content: string): TranscriptUtterance[] {
  if (!content) return [];
  try {
    const parsed = JSON.parse(content);
    if (Array.isArray(parsed)) {
      return parsed.filter((u) => u && typeof u.text === 'string');
    }
    if (parsed && Array.isArray(parsed.utterances)) {
      return parsed.utterances.filter((u: any) => u && typeof u.text === 'string');
    }
    return [];
  } catch {
    return [];
  }
}

/**
 * Formats transcript content into readable `Speaker: text` lines,
 * resolving internal speaker names via `userMap` (aircallUserId -> displayName) when available.
 */
export function formatTranscriptAsText(
  content: string,
  options?: {
    userMap?: Map<string, string>;
    leadName?: string;
    author?: string;
  }
): string {
  const utterances = parseTranscriptUtterances(content);
  if (utterances.length === 0) {
    return content || '';
  }

  return utterances
    .map((u) => {
      let speakerName = u.speaker || u.participant_type || 'Unknown';
      if (u.participant_type === 'internal') {
        speakerName =
          (u.user_id && options?.userMap?.get(String(u.user_id))) ||
          u.speaker ||
          options?.author ||
          'Internal Agent';
      } else if (u.participant_type === 'external' && options?.leadName) {
        speakerName = options.leadName;
      }
      return `${speakerName}: ${u.text}`;
    })
    .join('\n');
}

export function escapeCsvCell(cellData: unknown): string {
  if (cellData === null || cellData === undefined) {
    return '';
  }
  const stringData = String(cellData);
  if (stringData.includes('"') || stringData.includes(',') || stringData.includes('\n') || stringData.includes('\r')) {
    return `"${stringData.replace(/"/g, '""')}"`;
  }
  return stringData;
}

export function buildTranscriptsCsv(
  items: ExportableTranscriptItem[],
  userMap?: Map<string, string>
): string {
  const headers = [
    'Lead Name',
    'Call ID',
    'Phone Number',
    'User',
    'Account Manager',
    'Date',
    'Time',
    'Duration',
    'Transcript',
    'AI Summary',
  ];

  const rows = items.map((item) => {
    const parsedDate = item.date ? new Date(item.date) : null;
    const isValidDate = parsedDate && !Number.isNaN(parsedDate.getTime());
    const formattedText = formatTranscriptAsText(item.content, {
      userMap,
      leadName: item.leadName,
      author: item.author || item.user,
    });

    return [
      escapeCsvCell(item.leadName || 'Unknown'),
      escapeCsvCell(item.callId || ''),
      escapeCsvCell(item.phoneNumber || ''),
      escapeCsvCell(item.user || 'Unassigned'),
      escapeCsvCell(item.accountManager || ''),
      escapeCsvCell(isValidDate ? parsedDate.toLocaleDateString() : ''),
      escapeCsvCell(isValidDate ? parsedDate.toLocaleTimeString() : ''),
      escapeCsvCell(item.duration || ''),
      escapeCsvCell(formattedText),
      escapeCsvCell(item.summary || ''),
    ].join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export function buildTranscriptsTxt(
  items: ExportableTranscriptItem[],
  userMap?: Map<string, string>
): string {
  return items
    .map((item) => {
      const parsedDate = item.date ? new Date(item.date) : null;
      const dateStr =
        parsedDate && !Number.isNaN(parsedDate.getTime())
          ? parsedDate.toLocaleString()
          : item.date || 'Unknown Date';
      const header = [
        '========================================',
        `Lead: ${item.leadName || 'Unknown'}`,
        `Call ID: ${item.callId || 'N/A'}`,
        item.phoneNumber ? `Phone: ${item.phoneNumber}` : null,
        `User: ${item.user || 'Unassigned'}`,
        `Date: ${dateStr}`,
        item.duration ? `Duration: ${item.duration}` : null,
        '========================================',
      ]
        .filter(Boolean)
        .join('\n');

      const body = formatTranscriptAsText(item.content, {
        userMap,
        leadName: item.leadName,
        author: item.author || item.user,
      });

      const summarySection = item.summary ? `\n\n[AI Summary]\n${item.summary}` : '';
      return `${header}\n${body}${summarySection}`;
    })
    .join('\n\n\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', filename);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
