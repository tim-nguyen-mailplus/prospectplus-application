import type { Activity } from '@/lib/types';

export type ActivityChannel = 'profile_changes' | 'imports_billing' | 'api_sync' | 'general';

export type ProfileFieldSection =
  | 'company_info'
  | 'contact_comms'
  | 'addresses'
  | 'status_pipeline'
  | 'ownership'
  | 'billing_invoicing'
  | 'services'
  | 'other';

export interface ParsedFieldDiff {
  fieldLabel: string;
  oldValue: string;
  newValue: string;
  section: ProfileFieldSection;
}

export interface ClassifiedActivity {
  channel: ActivityChannel;
  /** True when the entry modifies Lead/Company profile fields, status, contacts, addresses, ownership, or services (including via API). */
  isProfileChange: boolean;
  subLabel: string;
  fieldDiffs: ParsedFieldDiff[];
  sections: ProfileFieldSection[];
  summaryText: string;
}

export const PROFILE_SECTION_META: Record<
  ProfileFieldSection,
  { label: string; badgeClass: string }
> = {
  company_info: {
    label: 'Company Info',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  contact_comms: {
    label: 'Contact & Comms',
    badgeClass: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  addresses: {
    label: 'Addresses',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  status_pipeline: {
    label: 'Status & Pipeline',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  ownership: {
    label: 'Ownership & Team',
    badgeClass: 'bg-violet-50 text-violet-700 border-violet-200',
  },
  billing_invoicing: {
    label: 'Billing & Invoicing',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  services: {
    label: 'Services',
    badgeClass: 'bg-cyan-50 text-cyan-800 border-cyan-200',
  },
  other: {
    label: 'Other Fields',
    badgeClass: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

const FIELD_SECTION_RULES: Array<{ section: ProfileFieldSection; keywords: string[] }> = [
  {
    section: 'company_info',
    keywords: [
      'company name',
      'industry',
      'abn',
      'website',
      'company description',
      'lead type',
      'rta display name',
      'partner location',
      'parent company',
    ],
  },
  {
    section: 'contact_comms',
    keywords: [
      'accounts email',
      'service email',
      'accounts phone',
      'phone',
      'email',
      'contact',
    ],
  },
  {
    section: 'addresses',
    keywords: ['site address', 'postal address', 'billing address', 'address'],
  },
  {
    section: 'status_pipeline',
    keywords: [
      'customer status',
      'status reason',
      'status',
      'bucket',
      'follow-up date',
      'snoozed until',
      'cancellation',
    ],
  },
  {
    section: 'ownership',
    keywords: ['franchisee', 'sales rep', 'dialer', 'account manager', 'assigned'],
  },
  {
    section: 'billing_invoicing',
    keywords: [
      'invoice',
      'fuel surcharge',
      'maap',
      'po#',
      'customer po',
      'portal',
      'batch printing',
      'debtor campaign',
      'consolidated',
      'national accounts',
      "ho's name",
      'admin fee',
      'pricing notes',
      'billing',
      'payment',
      'credit',
    ],
  },
  {
    section: 'services',
    keywords: ['carrier', 'shipmate', 'localmile', 'service'],
  },
];

export function resolveFieldSection(fieldLabel: string): ProfileFieldSection {
  const lower = fieldLabel.trim().toLowerCase();
  for (const rule of FIELD_SECTION_RULES) {
    if (rule.keywords.some((kw) => lower.includes(kw))) {
      return rule.section;
    }
  }
  return 'other';
}

/**
 * Parses structured field diffs from activity notes.
 * Supports:
 * 1) `Details updated: Company Name ("Old" → "New"), Phone ("—" → "0400...")`
 * 2) `Status (Open → Paid); Amount ($100.00 → $150.00)`
 */
export function parseActivityFieldDiffs(notes: string): {
  diffs: ParsedFieldDiff[];
  summaryText: string;
} {
  if (!notes || typeof notes !== 'string') {
    return { diffs: [], summaryText: '' };
  }

  const trimmed = notes.trim();
  const diffs: ParsedFieldDiff[] = [];

  // Pattern 1: Quoted diffs from updateLeadDetails: Label ("old" → "new")
  const quotedPattern = /([^,;:\n()]+?)\s*\("([^"]*)"\s*(?:→|->)\s*"([^"]*)"\)/g;
  let match: RegExpExecArray | null;
  let working = trimmed;

  while ((match = quotedPattern.exec(trimmed)) !== null) {
    const rawLabel = match[1]
      .replace(/^Details updated:\s*/i, '')
      .replace(/^Company details updated:\s*/i, '')
      .trim();
    if (!rawLabel) continue;
    diffs.push({
      fieldLabel: rawLabel,
      oldValue: match[2] || '—',
      newValue: match[3] || '—',
      section: resolveFieldSection(rawLabel),
    });
  }

  if (diffs.length > 0) {
    const hasPrefix = /^Details updated:/i.test(trimmed);
    const summaryText = hasPrefix
      ? `Updated ${diffs.length} profile field${diffs.length === 1 ? '' : 's'}`
      : working.replace(quotedPattern, '').replace(/^[,;\s]+|[,;\s]+$/g, '') ||
        `Updated ${diffs.length} field${diffs.length === 1 ? '' : 's'}`;
    return { diffs, summaryText };
  }

  // Pattern 2: Unquoted diffs (e.g. invoice diffs): Label (old → new)
  const unquotedPattern = /([^;:\n()]+?)\s*\(([^()→]+?)\s*(?:→|->)\s*([^()]+?)\)/g;
  while ((match = unquotedPattern.exec(trimmed)) !== null) {
    const rawLabel = match[1].trim();
    if (!rawLabel || rawLabel.length > 60) continue;
    diffs.push({
      fieldLabel: rawLabel,
      oldValue: match[2].trim() || '—',
      newValue: match[3].trim() || '—',
      section: resolveFieldSection(rawLabel),
    });
  }

  if (diffs.length > 0) {
    return {
      diffs,
      summaryText: `Updated ${diffs.length} field${diffs.length === 1 ? '' : 's'}`,
    };
  }

  return { diffs: [], summaryText: trimmed };
}

const IMPORT_SOURCES = new Set([
  'bulk_import',
  'csv_bulk_import',
  'csv_upload',
  'csv',
  'import_wizard',
  'manual_invoice_creation',
  'manual_invoice_update',
  'accounting_payment_cascade',
]);

const API_SOURCES = new Set([
  'api',
  'webhook',
  'netsuite',
  'automation',
  'cron',
  'system',
]);

function inferSectionsFromNonDiffNote(notesLower: string): ProfileFieldSection[] {
  const sections = new Set<ProfileFieldSection>();
  if (
    notesLower.includes('contact added') ||
    notesLower.includes('contact updated') ||
    notesLower.includes('contact ') ||
    notesLower.includes('phone') ||
    notesLower.includes('email')
  ) {
    sections.add('contact_comms');
  }
  if (notesLower.includes('address')) {
    sections.add('addresses');
  }
  if (
    notesLower.includes('status') ||
    notesLower.includes('bucket') ||
    notesLower.includes('cancellation') ||
    notesLower.includes('cancelled') ||
    notesLower.includes('withdrawn') ||
    notesLower.includes('signed') ||
    notesLower.includes('won') ||
    notesLower.includes('lost')
  ) {
    sections.add('status_pipeline');
  }
  if (
    notesLower.includes('assigned') ||
    notesLower.includes('franchisee') ||
    notesLower.includes('sales rep') ||
    notesLower.includes('dialer') ||
    notesLower.includes('account manager')
  ) {
    sections.add('ownership');
  }
  if (
    notesLower.includes('service') ||
    notesLower.includes('shipmate') ||
    notesLower.includes('localmile')
  ) {
    sections.add('services');
  }
  if (
    notesLower.includes('company name') ||
    notesLower.includes('rta display') ||
    notesLower.includes('avatar') ||
    notesLower.includes('parent company') ||
    notesLower.includes('abn')
  ) {
    sections.add('company_info');
  }
  if (
    notesLower.includes('fuel surcharge') ||
    notesLower.includes('invoice terms') ||
    notesLower.includes('billing') ||
    notesLower.includes('pricing')
  ) {
    sections.add('billing_invoicing');
  }
  return Array.from(sections);
}

function hasProfileChangeSignals(notesLower: string, diffs: ParsedFieldDiff[]): boolean {
  if (diffs.length > 0) return true;
  return (
    notesLower.startsWith('details updated') ||
    notesLower.startsWith('lead details updated') ||
    notesLower.startsWith('company details updated') ||
    notesLower.startsWith('lead updated') ||
    notesLower.startsWith('company created') ||
    notesLower.includes('details updated') ||
    notesLower.includes('new contact') ||
    notesLower.includes('contact updated') ||
    (notesLower.includes('contact ') && notesLower.includes('deleted')) ||
    notesLower.includes('lead assigned to') ||
    notesLower.includes('lead unassigned') ||
    notesLower.includes('lead avatar updated') ||
    notesLower.includes('address') ||
    notesLower.includes('cancellation') ||
    notesLower.includes('cancelled') ||
    notesLower.includes('withdrawn') ||
    notesLower.includes('status:') ||
    notesLower.includes('netsuite status:') ||
    notesLower.includes('status updated') ||
    notesLower.includes('status changed') ||
    notesLower.includes('status set to') ||
    notesLower.includes('bucket') ||
    notesLower.includes('service') ||
    notesLower.includes('franchisee') ||
    notesLower.includes('rta display name')
  );
}

export function classifyActivityEntry(activity: Activity): ClassifiedActivity {
  const anyAct = activity as unknown as Record<string, unknown>;
  const notes = (activity.notes || '').trim();
  const notesLower = notes.toLowerCase();
  const authorLower = (activity.author || '').trim().toLowerCase();
  const sourceLower = String(anyAct.source || '').trim().toLowerCase();
  const typeLower = String(activity.type || '').trim().toLowerCase();

  const { diffs, summaryText } = parseActivityFieldDiffs(notes);

  // 1. Imports & Billing (bulk imports of invoices/bills/payments/templates, invoice & payment cascades)
  const isImportOrBilling =
    IMPORT_SOURCES.has(sourceLower) ||
    typeLower === 'import' ||
    typeLower === 'payment' ||
    anyAct.isCsvUpload === true ||
    authorLower.includes('bulk import') ||
    authorLower.includes('payment bulk import') ||
    notesLower.includes('bulk import') ||
    notesLower.includes('csv bulk import') ||
    notesLower.includes('csv import') ||
    notesLower.includes('imported invoice') ||
    notesLower.includes('imported bill') ||
    notesLower.includes('invoice template') ||
    notesLower.includes('created netsuite invoice') ||
    notesLower.includes('updated netsuite invoice') ||
    notesLower.includes('customer invoice #') ||
    notesLower.includes('linked franchisee bill') ||
    notesLower.includes('payment bulk import') ||
    notesLower.includes('credit memo');

  if (isImportOrBilling) {
    let subLabel = 'Import / Billing';
    if (notesLower.includes('payment') || typeLower === 'payment') {
      subLabel = 'Payment Import';
    } else if (notesLower.includes('bill')) {
      subLabel = 'Bill Import';
    } else if (notesLower.includes('template')) {
      subLabel = 'Template Import';
    } else if (notesLower.includes('invoice')) {
      subLabel = notesLower.includes('imported') || notesLower.includes('bulk')
        ? 'Invoice Import'
        : 'Invoice Update';
    }
    return {
      channel: 'imports_billing',
      isProfileChange: false,
      subLabel,
      fieldDiffs: diffs,
      sections: diffs.length > 0 ? Array.from(new Set(diffs.map((d) => d.section))) : ['billing_invoicing'],
      summaryText,
    };
  }

  // 2. API & Automated Syncs
  const isApiOrSync =
    API_SOURCES.has(sourceLower) ||
    authorLower.includes('external api') ||
    authorLower.includes('netsuite api') ||
    authorLower === 'api' ||
    authorLower.includes('webhook') ||
    notesLower.includes('via api') ||
    notesLower.includes('via external api') ||
    notesLower.includes('via netsuite api') ||
    notesLower.includes('netsuite sync') ||
    notesLower.includes('service sync') ||
    anyAct.isAutomated === true ||
    anyAct.automated === true ||
    anyAct.isSystem === true;

  if (isApiOrSync) {
    let subLabel = 'API Sync';
    if (authorLower.includes('netsuite') || notesLower.includes('netsuite')) {
      subLabel = 'NetSuite API';
    } else if (authorLower.includes('external api') || notesLower.includes('external api')) {
      subLabel = 'External API';
    } else if (notesLower.includes('webhook') || sourceLower === 'webhook') {
      subLabel = 'Webhook';
    } else if (anyAct.isAutomated === true || sourceLower === 'automation' || sourceLower === 'cron') {
      subLabel = 'Automation';
    }
    const isProfileChange = hasProfileChangeSignals(notesLower, diffs);
    const inferredSections =
      diffs.length > 0
        ? Array.from(new Set(diffs.map((d) => d.section)))
        : inferSectionsFromNonDiffNote(notesLower);
    const sections =
      isProfileChange && inferredSections.length === 0
        ? (['company_info'] as ProfileFieldSection[])
        : inferredSections;
    return {
      channel: 'api_sync',
      isProfileChange,
      subLabel,
      fieldDiffs: diffs,
      sections,
      summaryText,
    };
  }

  // 3. Profile & Field Changes (Lead / Company profile updates, contacts, addresses, status, ownership, services)
  const isProfileChange = hasProfileChangeSignals(notesLower, diffs);

  if (isProfileChange) {
    const sections =
      diffs.length > 0
        ? Array.from(new Set(diffs.map((d) => d.section)))
        : inferSectionsFromNonDiffNote(notesLower);

    let subLabel = 'Profile Update';
    if (sections.includes('status_pipeline') && (notesLower.includes('cancellation') || notesLower.includes('cancelled') || notesLower.includes('withdrawn'))) {
      subLabel = 'Cancellation';
    } else if (sections.includes('status_pipeline') && diffs.length === 0) {
      subLabel = 'Status Change';
    } else if (notesLower.includes('contact')) {
      subLabel = 'Contact Change';
    } else if (sections.includes('addresses') && diffs.length === 0) {
      subLabel = 'Address Change';
    } else if (sections.includes('ownership') && diffs.length === 0) {
      subLabel = 'Ownership';
    } else if (sections.includes('services') && diffs.length === 0) {
      subLabel = 'Service Change';
    }

    return {
      channel: 'profile_changes',
      isProfileChange: true,
      subLabel,
      fieldDiffs: diffs,
      sections: sections.length > 0 ? sections : ['other'],
      summaryText,
    };
  }

  // 4. General / Other Activity (Calls, Emails, Check-ins, Misc)
  let subLabel: string = activity.type || 'Update';
  if (activity.type === 'Call' || activity.type === 'CS Call' || Boolean(activity.callId)) {
    subLabel = 'Call';
  } else if (activity.type === 'Email') {
    subLabel = 'Email';
  } else if (notesLower.includes('checked in') || notesLower.includes('check-in')) {
    subLabel = 'Check-in';
  }

  return {
    channel: 'general',
    isProfileChange: false,
    subLabel,
    fieldDiffs: [],
    sections: [],
    summaryText: notes,
  };
}
