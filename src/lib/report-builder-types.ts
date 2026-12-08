export type ReportFieldType = 'string' | 'number' | 'currency' | 'boolean' | 'date' | 'array';

export type CriteriaOperator =
  | 'equals'
  | 'not_equals'
  | 'contains'
  | 'not_contains'
  | 'starts_with'
  | 'gt'
  | 'gte'
  | 'lt'
  | 'lte'
  | 'between'
  | 'in'
  | 'is_empty'
  | 'is_not_empty'
  | 'date_preset';

export type DatePresetValue =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'last_week'
  | 'this_month'
  | 'last_month'
  | 'last_7_days'
  | 'last_30_days'
  | 'last_90_days'
  | 'this_year';

export interface ReportFieldSchema {
  key: string;
  label: string;
  type: ReportFieldType;
  /** Optional dot-path if nested inside document, defaults to key */
  path?: string;
  /** Optional fallback paths checked in order if primary path is empty/missing */
  fallbackPaths?: string[];
  /** Whether this field can be pushed down to Firestore where() */
  queryable?: boolean;
  /** Optional known enum values for quick selection */
  enumValues?: string[];
}

export interface ReportCollectionSchema {
  key: string;
  label: string;
  description: string;
  /** Top-level collection name or collectionGroup name */
  firestoreCollection: string;
  isCollectionGroup: boolean;
  /** Parent path display e.g. "companies/{companyId}/invoices" */
  pathDisplay: string;
  /** Feature key in roleAccessMatrix / use-permissions */
  featureId: string;
  /** Optional field name used to scope Franchisee users to their own franchisee */
  franchiseeField?: string;
  /** Optional default sort field */
  defaultSortField?: string;
  defaultSortDirection?: 'asc' | 'desc';
  fields: ReportFieldSchema[];
}

export interface CriteriaRule {
  id: string;
  kind: 'rule';
  field: string;
  operator: CriteriaOperator;
  value?: string | number | boolean | string[];
  valueTo?: string | number;
}

export interface CriteriaGroup {
  id: string;
  kind: 'group';
  logic: 'AND' | 'OR';
  items: Array<CriteriaRule | CriteriaGroup>;
}

export type SummaryType = 'none' | 'group' | 'count' | 'sum' | 'avg' | 'min' | 'max';

export interface ResultColumn {
  id: string;
  field: string;
  customLabel?: string;
  summaryType: SummaryType;
  sortDirection?: 'asc' | 'desc' | null;
  sortPriority?: number;
  isFormula?: boolean;
  formulaExpression?: string;
  formulaType?: 'string' | 'number' | 'currency';
}

export type HighlightColor = 'emerald' | 'amber' | 'rose' | 'navy' | 'slate';

export interface HighlightingRule {
  id: string;
  label: string;
  field: string;
  operator: CriteriaOperator;
  value?: string | number | boolean | string[];
  valueTo?: string | number;
  color: HighlightColor;
  bold?: boolean;
}

export type RuntimeFilterControlType = 'auto' | 'text' | 'dropdown' | 'multi_dropdown';

export interface AvailableFilter {
  id: string;
  field: string;
  label?: string;
  defaultOperator?: CriteriaOperator;
  controlType?: RuntimeFilterControlType;
}

export type AudienceVisibility = 'private' | 'shared' | 'public';

export interface ReportAudience {
  visibility: AudienceVisibility;
  roles: string[];
  userIds: string[];
}

export type ScheduleFrequency = 'daily' | 'weekly' | 'monthly';

export interface ReportSchedule {
  enabled: boolean;
  frequency: ScheduleFrequency;
  dayOfWeek?: number; // 0 (Sun) - 6 (Sat) for weekly
  dayOfMonth?: number; // 1 - 28 for monthly
  timeAest: string; // "HH:mm" e.g. "08:00"
  recipientUserIds: string[];
  recipientEmails: string[];
  format: 'html_and_csv' | 'csv_only';
  subject?: string;
  introNote?: string;
  lastSentAt?: string | null;
}

export interface SavedReportDefinition {
  id?: string;
  title: string;
  description?: string;
  collectionKey: string;
  criteria: CriteriaGroup;
  columns: ResultColumn[];
  highlighting: HighlightingRule[];
  availableFilters: AvailableFilter[];
  audience: ReportAudience;
  schedule: ReportSchedule;
  ownerUid: string;
  ownerName: string;
  ownerEmail: string;
  createdAt?: string;
  updatedAt?: string;
  lastRunAt?: string | null;
  lastRunCount?: number | null;
}

export interface RuntimeFilterValue {
  field: string;
  operator: CriteriaOperator;
  value?: string | number | boolean | string[];
  valueTo?: string | number;
}

export type ReportExportMode = 'csv_compact' | 'csv_exploded' | 'xlsx_multisheet';

export interface ReportOutputRow {
  rowId: string;
  cells: Record<string, unknown>;
  highlight?: {
    color: HighlightColor;
    bold?: boolean;
    ruleLabel: string;
  } | null;
}

export interface ReportRunResult {
  columns: Array<{
    id: string;
    key: string;
    label: string;
    type: ReportFieldType;
    summaryType: SummaryType;
    isFormula?: boolean;
  }>;
  rows: ReportOutputRow[];
  totalMatched: number;
  rawDocsScanned: number;
  truncated: boolean;
  executionMs: number;
  isGrouped: boolean;
  filterOptions?: Record<string, string[]>;
}

export interface AudienceRoleOption {
  role: string;
  hasCollectionAccess: boolean;
  reason?: string;
}

export interface AudienceUserOption {
  uid: string;
  displayName: string;
  email: string;
  roles: string[];
  hasCollectionAccess: boolean;
  reason?: string;
}
