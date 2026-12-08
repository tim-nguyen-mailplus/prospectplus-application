import type { SavedReportDefinition } from './report-builder-types';

export interface ReportStarterTemplate {
  key: string;
  title: string;
  description: string;
  collectionKey: string;
  badge: string;
  buildDraft: (owner: { uid: string; name: string; email: string }) => SavedReportDefinition;
}

const DEFAULT_SCHEDULE = {
  enabled: false,
  frequency: 'weekly' as const,
  dayOfWeek: 1,
  timeAest: '08:00',
  recipientUserIds: [],
  recipientEmails: [],
  format: 'html_and_csv' as const,
  subject: '',
  introNote: '',
};

export const REPORT_STARTER_TEMPLATES: ReportStarterTemplate[] = [
  {
    key: 'active-companies-by-franchisee',
    title: 'Active Companies by Franchisee',
    description: 'Signed/active customer accounts grouped by Franchisee with account count and total MRR.',
    collectionKey: 'companies',
    badge: 'Summary',
    buildDraft: (owner) => ({
      title: 'Active Companies by Franchisee',
      description: 'Account count and MRR summary grouped by Franchisee.',
      collectionKey: 'companies',
      criteria: {
        id: 'root',
        kind: 'group',
        logic: 'AND',
        items: [
          {
            id: 'r_status',
            kind: 'rule',
            field: 'status',
            operator: 'in',
            value: 'Active, Signed',
          },
        ],
      },
      columns: [
        { id: 'c_fran', field: 'franchisee', summaryType: 'group', sortDirection: 'asc', sortPriority: 1 },
        { id: 'c_cnt', field: 'companyName', customLabel: 'Accounts', summaryType: 'count' },
        { id: 'c_mrr', field: 'mrr', customLabel: 'Total MRR', summaryType: 'sum', sortDirection: 'desc', sortPriority: 2 },
      ],
      highlighting: [],
      availableFilters: [
        { id: 'af_state', field: 'state', label: 'State', defaultOperator: 'equals' },
        { id: 'af_fran', field: 'franchisee', label: 'Franchisee', defaultOperator: 'contains' },
      ],
      audience: { visibility: 'private', roles: [], userIds: [] },
      schedule: DEFAULT_SCHEDULE,
      ownerUid: owner.uid,
      ownerName: owner.name,
      ownerEmail: owner.email,
    }),
  },
  {
    key: 'overdue-unpaid-invoices',
    title: 'Overdue & Unpaid Invoices',
    description: 'Invoices with a remaining balance due, highlighting overdue balances in rose.',
    collectionKey: 'invoices',
    badge: 'Finance',
    buildDraft: (owner) => ({
      title: 'Overdue & Unpaid Invoices',
      description: 'Open invoices with balance due > $0.',
      collectionKey: 'invoices',
      criteria: {
        id: 'root',
        kind: 'group',
        logic: 'AND',
        items: [
          { id: 'r_bal', kind: 'rule', field: 'balanceDue', operator: 'gt', value: 0 },
        ],
      },
      columns: [
        { id: 'c_inv', field: 'invoiceNumber', summaryType: 'none' },
        { id: 'c_comp', field: 'companyName', summaryType: 'none' },
        { id: 'c_fran', field: 'franchisee', summaryType: 'none' },
        { id: 'c_stat', field: 'status', summaryType: 'none' },
        { id: 'c_due', field: 'dueDate', summaryType: 'none', sortDirection: 'asc', sortPriority: 1 },
        { id: 'c_bal', field: 'balanceDue', summaryType: 'none' },
      ],
      highlighting: [
        {
          id: 'hl_overdue',
          label: 'Overdue Invoice',
          field: 'status',
          operator: 'equals',
          value: 'Overdue',
          color: 'rose',
          bold: true,
        },
      ],
      availableFilters: [
        { id: 'af_comp', field: 'companyName', label: 'Company', defaultOperator: 'contains' },
        { id: 'af_stat', field: 'status', label: 'Status', defaultOperator: 'equals' },
      ],
      audience: { visibility: 'private', roles: [], userIds: [] },
      schedule: DEFAULT_SCHEDULE,
      ownerUid: owner.uid,
      ownerName: owner.name,
      ownerEmail: owner.email,
    }),
  },
  {
    key: 'open-cs-requests',
    title: 'Open Customer Success Requests',
    description: 'Pending cancellation, service change, and fuel surcharge retention requests.',
    collectionKey: 'cs_requests',
    badge: 'Retention',
    buildDraft: (owner) => ({
      title: 'Open Customer Success Requests',
      description: 'Pending CS requests ordered by requested date.',
      collectionKey: 'cs_requests',
      criteria: {
        id: 'root',
        kind: 'group',
        logic: 'AND',
        items: [
          { id: 'r_pend', kind: 'rule', field: 'status', operator: 'equals', value: 'Pending' },
        ],
      },
      columns: [
        { id: 'c_comp', field: 'companyName', summaryType: 'none' },
        { id: 'c_type', field: 'requestType', summaryType: 'none' },
        { id: 'c_fran', field: 'franchisee', summaryType: 'none' },
        { id: 'c_mrr', field: 'currentMrr', summaryType: 'none' },
        { id: 'c_req', field: 'requestedDate', summaryType: 'none', sortDirection: 'desc', sortPriority: 1 },
      ],
      highlighting: [
        {
          id: 'hl_cancel',
          label: 'Cancellation Request',
          field: 'requestType',
          operator: 'equals',
          value: 'cancellation',
          color: 'amber',
          bold: true,
        },
      ],
      availableFilters: [
        { id: 'af_type', field: 'requestType', label: 'Request Type', defaultOperator: 'equals' },
      ],
      audience: { visibility: 'private', roles: [], userIds: [] },
      schedule: DEFAULT_SCHEDULE,
      ownerUid: owner.uid,
      ownerName: owner.name,
      ownerEmail: owner.email,
    }),
  },
  {
    key: 'recent-visit-notes',
    title: 'Recent Field Visit Notes (30d)',
    description: 'Door-to-door field visits captured over the last 30 days.',
    collectionKey: 'visitnotes',
    badge: 'Field Sales',
    buildDraft: (owner) => ({
      title: 'Recent Field Visit Notes (30d)',
      description: 'Field visit activity from the last 30 days.',
      collectionKey: 'visitnotes',
      criteria: {
        id: 'root',
        kind: 'group',
        logic: 'AND',
        items: [
          { id: 'r_30d', kind: 'rule', field: 'createdAt', operator: 'date_preset', value: 'last_30_days' },
        ],
      },
      columns: [
        { id: 'c_comp', field: 'companyName', summaryType: 'none' },
        { id: 'c_cap', field: 'capturedByName', summaryType: 'none' },
        { id: 'c_fran', field: 'franchisee', summaryType: 'none' },
        { id: 'c_out', field: 'outcome', summaryType: 'none' },
        { id: 'c_dt', field: 'createdAt', summaryType: 'none', sortDirection: 'desc', sortPriority: 1 },
      ],
      highlighting: [],
      availableFilters: [
        { id: 'af_cap', field: 'capturedByName', label: 'Captured By', defaultOperator: 'contains' },
      ],
      audience: { visibility: 'private', roles: [], userIds: [] },
      schedule: DEFAULT_SCHEDULE,
      ownerUid: owner.uid,
      ownerName: owner.name,
      ownerEmail: owner.email,
    }),
  },
];
