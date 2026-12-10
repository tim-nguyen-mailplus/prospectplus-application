export type CommissionEventType = 'new_signup' | 'resell';

export interface ServiceLineSummary {
  name: string;
  rate: number;
  rateType?: string;
  frequencyLabel: string;
}

export interface SalesCommissionRecord {
  companyId: string;
  entityId: string;
  companyName: string;
  franchisee: string;
  state: string;
  customerSource: string;
  customerStatus: string;
  eventType: CommissionEventType;
  processResellCommission: boolean;
  signedDate: string | null;
  signedMonth: string | null; // YYYY-MM
  /** Authoritative person credited with the commission (Quote / Signup / Resell) */
  signedUpAccountManager: string;
  /** Who sent out the accepted/latest quote (SCF createdByName) */
  quoteSentBy: string;
  /** Who processed/sent the resell SCF if eventType === 'resell' */
  resellBy: string;
  currentAccountManager: string;
  salesRepAssigned: string;
  leadAccountManager: string;
  hasAmDiscrepancy: boolean;
  isAmLocked: boolean;
  services: ServiceLineSummary[];
  serviceCount: number;
  mrr: number;
}

export interface AmCommissionRollup {
  accountManager: string;
  customerCount: number;
  resellCount: number;
  serviceCount: number;
  totalMrr: number;
  discrepancyCount: number;
}

export interface SalesCommissionSummary {
  totalCustomers: number;
  totalResells: number;
  totalMrr: number;
  totalServices: number;
  discrepancyCount: number;
  byAccountManager: AmCommissionRollup[];
}

export interface SalesCommissionResponse {
  records: SalesCommissionRecord[];
  summary: SalesCommissionSummary;
  filterOptions: {
    months: string[];
    accountManagers: string[];
  };
  generatedAt: string;
}
