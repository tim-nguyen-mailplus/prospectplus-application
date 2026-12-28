export type ImportType =
  | 'products'
  | 'services'
  | 'company_fee_rules'
  | 'debt_management'
  | 'invoice_templates'
  | 'lpo_leads'
  | 'operators'
  | 'invoices'
  | 'bills'
  | 'payments'
  | 'credit_memos'
  | 'bill_credits'
  | 'journals'
  | 'marketing_leads'
  | 'surveys';

export const VALID_IMPORT_TYPES = new Set<ImportType>([
  'products',
  'services',
  'company_fee_rules',
  'debt_management',
  'invoice_templates',
  'lpo_leads',
  'operators',
  'invoices',
  'bills',
  'payments',
  'credit_memos',
  'bill_credits',
  'journals',
  'marketing_leads',
  'surveys',
]);

export interface GenericRevertOperation {
  /** Full Firestore document path, e.g. "products/123" or "companies/abc/invoices/inv1" */
  docPath: string;
  /** 'create' deletes the doc on revert; 'update' restores previousData */
  action: 'create' | 'update';
  /** When true, revert performs a full non-merged set(previousData). */
  replaceDoc?: boolean;
  /** Snapshot of field values before the import. */
  previousData?: Record<string, any> | null;
  /** Fields that did not exist prior to the import and should be deleted on revert. */
  deleteFields?: string[];
}

export interface ImportBatchSummary {
  totalRows?: number;
  created?: number;
  updated?: number;
  unchanged?: number;
  skipped?: number;
  failed?: number;
  [key: string]: number | string | undefined;
}

export interface ImportLogEntry {
  id: string;
  importType: ImportType;
  fileName: string;
  status: 'applied' | 'reverted';
  createdAt: string;
  importedBy: string;
  importedByEmail?: string | null;
  summary?: ImportBatchSummary;
  operationCount?: number;
  revertedAt?: string;
  revertedBy?: string;
}
